import { groupEraserPreview, paintColdRegion } from './groupEraserPreview';
import type { Inputs } from './layerPainterInputs';
import { invalidateDraft } from '../../tiles/draftRestore';
import type { useStageScene } from './useStageScene';
import type { useStageBucket } from './useStageBucket';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageSelection } from './useStageSelection';
import { invalidateSmudgeAppend } from '../../utils/smudgeAppend';
import { viewportLayer } from '../canvas/infiniteView';
import { pageProjection } from './pageProjection';
import { layerPresentation } from './layerPresentation';
import { type Stroke, type DrawingLayer } from '../../types/harmony';
import {
  renderStroke,
  getLayerEffectiveOpacity, getEffectiveCelSourceFrame,
  getEffectiveFrameStrokes,
  getInterpolatedLayerTransform
} from '../../utils/canvasRenderer';
import { traceSelectionPath } from '../../utils/selectionUtils';
import { clearLiveAdoption, offerLiveAdoption } from '../../utils/layerHistoryCache';
import { adoptionOffer } from '../../utils/adoptionTarget';
import { paintLiveDraft } from './paintLiveDraft';
export function createLayerPainter(
  { scene, bucket, gesture, transformState, surfaces, selection }: Inputs,
  {
    ordered, eraseRegion, coldRegion,
    snapshot,
    draftStroke,
    viewport,
    worldWidth,
    worldHeight,
    getCachedLayerBitmap,
    lctx,
    canvasWidth,
    canvasHeight,
    layerBuffer
  }: {
    ordered: DrawingLayer[];
    coldRegion?: boolean;
    eraseRegion?: import('../../tiles/postHalo').Rect;
    snapshot: ((canvas: HTMLCanvasElement) => void) | undefined;
    draftStroke: Stroke | null;
    viewport: DOMMatrix | null;
    worldWidth: number;
    worldHeight: number;
    getCachedLayerBitmap: (
      key: string,
      strokes: Stroke[],
      tint?: string,
      view?: ReturnType<typeof viewportLayer>
    ) => HTMLCanvasElement;
    lctx: CanvasRenderingContext2D;
    canvasWidth: number;
    canvasHeight: number;
    layerBuffer: HTMLCanvasElement;
  }
) {
  const {
    activeLayerId,
    currentFrame,
    activeTool,
    isPlaying,
    symmetrySettings,
    symmetryMode,
    bucketBehind,
    brushOpacity
  } = scene;
  const { bucketMask } = bucket;
  const { liquifySessionRef, shiftLineAxisRef } = gesture;
  const {
    transformActive,
    transformCuts,
    transformOrigBounds,
    transformQuad,
    mapStrokesToQuad,
    transformOrigStrokes
  } = transformState;
  const { imageTick, layerBitmapCacheRef, liveAdoptionRef, adoptLiveBuffer } = surfaces;
  const present = layerPresentation(scene, surfaces, selection, canvasWidth, canvasHeight, layerBuffer, viewport, !!snapshot);

  // Seal the incremental pixels for pen-up adoption: layerBuffer already
  // holds base + draft, so the committed bitmap can adopt it instead of
  // replaying the whole stroke. Only paths whose live pixels match the
  // committed render (dab incremental, ribbon append) offer; everything
  // that overwrites layerBuffer drops the offer.
  const recordAdoption = (
    kind: 'ribbon' | 'dab' | 'scratch' | 'smudge',
    draft: Stroke, baseKey: string, baseStrokes: Stroke[], alphaLock: boolean,
    offerKey: string, adoptableTarget: boolean,
    projection?: import('./useStageSurfaces').LiveAdoptionCandidate['projection']
  ) => {
    // Only direct dabs and mirrored ribbons seal the entire symmetry batch.
    if (snapshot || (!!viewport !== !!projection) || shiftLineAxisRef.current ||
        (symmetryMode !== 'none' && (kind === 'scratch' || !adoptableTarget))) {
      dropAdoption(draft.id);
      return;
    }
    liveAdoptionRef.current = {
      kind, strokeId: draft.id, cacheKey: baseKey + (projection?.key ?? ''), projection,
      ribbonBaseKey: `${baseKey}:${baseStrokes.length}:${imageTick}`,
      baseCount: baseStrokes.length, pointsLength: draft.points.length,
      alphaLock, eco: scene.isEcoMode, width: canvasWidth, height: canvasHeight,
      symmetryMode, symmetrySettings, adoptableTarget
    };
    offerLiveAdoption(layerBitmapCacheRef.current, {
      key: offerKey + (projection?.key ?? ''), strokeId: draft.id, baseCount: baseStrokes.length,
      baseLastPoints: baseStrokes[baseStrokes.length - 1]?.points,
      canvas: layerBuffer, width: canvasWidth, height: canvasHeight,
      imgTick: imageTick, ready: false, swap: adoptLiveBuffer
    });
  };
  const dropAdoption = (strokeId?: string) => {
    if (strokeId === undefined || liveAdoptionRef.current?.strokeId === strokeId) {
      liveAdoptionRef.current = null;
    }
    clearLiveAdoption(layerBitmapCacheRef.current, strokeId);
  };

  const groupErase = scene.eraseIds && draftStroke?.tool === 'eraser'
    ? groupEraserPreview(draftStroke, scene, layerBuffer, worldWidth, worldHeight, eraseRegion) : null;
  let sharedCutPath: Path2D | undefined;
  // The viewport is fixed for this paint. Untransformed layers share the
  // projection and its key, while opacity and bitmap ownership stay per layer.
  const page = viewport && !scene.infiniteCanvas && !snapshot && !transformActive &&
    !liquifySessionRef.current && !bucketMask && !scene.lightTable &&
    pageProjection(viewport,canvasWidth,canvasHeight,worldWidth,worldHeight);
  const projection = page ? page.matrix : viewport;
  let defaultView: ReturnType<typeof viewportLayer> | undefined;
  const drawRawLayer = (
    targetCtx: CanvasRenderingContext2D,
    layer: (typeof ordered)[number],
    compositeOp: GlobalCompositeOperation,
    asMask: boolean
  ) => {
    const originals = transformOrigStrokes?.items.get(layer.id);
    const cut = transformCuts?.items.get(layer.id);
    const isCurrent = groupErase ? scene.eraseIds!.has(layer.id) : layer.id === activeLayerId;
    const strokes = getEffectiveFrameStrokes(layer, currentFrame);
    const preview = !snapshot && isCurrent && activeTool === 'paint' && !isPlaying ? bucketMask : null;
    if (strokes.length === 0 && layer.id !== scene.orderedPaperId && !(isCurrent && draftStroke) && !preview) return;
    const celSourceFrame = getEffectiveCelSourceFrame(layer, currentFrame) || currentFrame;
    const baseCacheKey = `${layer.id}:${celSourceFrame}:base`;

    const kf = getInterpolatedLayerTransform(layer, currentFrame);
    const view = !projection ? undefined
      : kf.x === 0 && kf.y === 0 && kf.rotation === 0 && kf.scale === 1
        ? (defaultView ??= viewportLayer(projection, worldWidth, worldHeight, kf))
        : viewportLayer(projection, worldWidth, worldHeight, kf);
    // A single opaque-opacity image needs no viewport-sized intermediate bitmap.
    // Keep isolated composition for masks, group blending and active edits.
    if (view && !snapshot && !scene.infiniteCanvas && !asMask && compositeOp === 'source-over' &&
        !scene.lightTable && !layer.effects && !layer.maskLayerId && !layer.clippingMask &&
        layer.id !== scene.orderedPaperId && !transformActive && !preview &&
        !(isCurrent && (draftStroke || liquifySessionRef.current)) &&
        strokes.length === 1 && strokes[0].tool === 'image' && !strokes[0].alphaLock &&
        !strokes[0].imageQuad && !strokes[0].clipPolys?.length &&
        getLayerEffectiveOpacity(layer, scene.layers, currentFrame, kf.opacity) === 1) {
      const direct = page && viewport ? viewportLayer(viewport,worldWidth,worldHeight,kf) : view;
      direct.paint(targetCtx, strokes[0]);
      return;
    }
    const paint = view?.paint ?? renderStroke;
    const base = () => getCachedLayerBitmap(baseCacheKey, strokes, undefined, view);
    let sourceCanvas: HTMLCanvasElement;
    if (isCurrent && liquifySessionRef.current) {
      sourceCanvas = liquifySessionRef.current.canvas;
    } else if (transformActive && (cut || originals)) {
      dropAdoption();
      lctx.clearRect(0, 0, canvasWidth, canvasHeight);
      invalidateSmudgeAppend(layerBuffer);
      invalidateDraft(layerBuffer);
      // Selection transforms float a new image over the unchanged cel.
      // Reuse its committed bitmap, including the viewport and image revision.
      // Whole-cel transforms replace every stroke, so no background is needed.
      if (cut && transformCuts && transformQuad && transformOrigBounds) {
        const original = base();
        // Retain only small selections, within a single shared budget for all target layers.
        if (!view && cut.bw * cut.bh * 4 * transformCuts.items.size <= 16 * 1024 * 1024) {
          cut.remember(original, imageTick);
        }
        const { tl, tr, bl, br } = transformQuad;
        const translated = !view && tr.x === tl.x + cut.bw && tr.y === tl.y &&
          bl.x === tl.x && bl.y === tl.y + cut.bh && br.x === tr.x && br.y === bl.y;
        lctx.drawImage(original, 0, 0);
        if (!translated || tl.x !== cut.bx || tl.y !== cut.by) {
          paint(lctx, cut.eraseMask);
          if (translated) {
            // A move needs only a clipped copy, never a PNG round trip.
            lctx.save();
            lctx.translate(tl.x - cut.bx, tl.y - cut.by);
            if (transformCuts.items.size > 1) {
              if (!sharedCutPath) {
                sharedCutPath = new Path2D();
                traceSelectionPath(sharedCutPath, transformCuts.polygons, transformCuts.inverted, canvasWidth, canvasHeight);
              }
              lctx.clip(sharedCutPath, 'evenodd');
            } else {
              traceSelectionPath(lctx, transformCuts.polygons, transformCuts.inverted, canvasWidth, canvasHeight);
              lctx.clip('evenodd');
            }
            lctx.drawImage(original, 0, 0);
            lctx.restore();
          } else {
            const image = cut.image(view ? undefined : original, imageTick);
            if (image) paint(lctx, mapStrokesToQuad([image], transformOrigBounds, transformQuad)[0]);
          }
        }
      } else if (originals && transformOrigBounds && transformQuad) {
        for (const st of mapStrokesToQuad(originals, transformOrigBounds, transformQuad)) paint(lctx, st);
      }
      sourceCanvas = layerBuffer;
    } else if (coldRegion && eraseRegion && !view && !layerBitmapCacheRef.current.has(baseCacheKey) &&
        !layer.effects?.blur && !layer.effects?.glow && !layer.effects?.dropShadow && !layer.effects?.outline?.enabled &&
        !layer.effects?.curvePoints?.length && (layer.effects?.curveMid ?? 128) === 128 &&
        paintColdRegion(lctx, strokes, eraseRegion)) {
      dropAdoption();
      invalidateSmudgeAppend(layerBuffer);
      invalidateDraft(layerBuffer);
      if (isCurrent && groupErase) groupErase(lctx, null);
      sourceCanvas = layerBuffer;
    } else if (isCurrent && groupErase) {
      dropAdoption();
      invalidateSmudgeAppend(layerBuffer);
      invalidateDraft(layerBuffer);
      groupErase(lctx, base(), view);
      sourceCanvas = layerBuffer;
    } else if (isCurrent && draftStroke) {
      // Held cel: the base bitmap is keyed by the source frame, but the
      // commit lands at the current frame. Offer the target key when the
      // commit materializes the held cel (or the base is empty).
      const offer = adoptionOffer({
        layerId: layer.id, currentFrame, celSourceFrame, baseKey: baseCacheKey,
        tool: draftStroke.tool, holdFrames: layer.holdFrames,
        alphaLock: layer.alphaLock, baseCount: strokes.length
      });
      sourceCanvas = paintLiveDraft({
        draftStroke, layer, strokes, ordered, base, baseCacheKey, snapshot, viewport, view, paint,
        lctx, layerBuffer, canvasWidth, canvasHeight, worldWidth, worldHeight,
        symmetryMode, symmetrySettings, isEcoMode: scene.isEcoMode, imageTick,
        shiftLineAxisRef, surfaces, recordAdoption, dropAdoption,
        offerKey: offer.key, adoptableTarget: offer.adoptableTarget
      });
    } else if (preview) {
      dropAdoption();
      invalidateSmudgeAppend(layerBuffer);
      invalidateDraft(layerBuffer);
      lctx.clearRect(0, 0, canvasWidth, canvasHeight);
      lctx.drawImage(base(), 0, 0);
      lctx.save();
      lctx.globalCompositeOperation = bucketBehind
        ? 'destination-over'
        : layer.alphaLock
          ? 'source-atop'
          : 'source-over';
      lctx.globalAlpha = brushOpacity * 0.45;
      if (view) lctx.setTransform(view.matrix);
      lctx.drawImage(preview.canvas, preview.x, preview.y);
      lctx.restore();
      sourceCanvas = layerBuffer;
    } else {
      sourceCanvas = base();
    }

    if (page) {
      targetCtx.save();
      targetCtx.translate(page.dx,page.dy);
    }
    try {
      present(targetCtx, layer, strokes, sourceCanvas, kf, compositeOp, asMask, isCurrent, view?.key);
    } finally {
      if (page) targetCtx.restore();
    }
  };

  return drawRawLayer;
}
