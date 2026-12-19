import type { Inputs } from './layerPainterInputs';
import { clipDabAppend } from '../../tiles/dabAppend';
import { layerCacheCapacity } from '../../utils/bitmapBudget';
import { invalidateDraft, restoreDraft } from '../../tiles/draftRestore';
import type { useStageScene } from './useStageScene';
import type { useStageBucket } from './useStageBucket';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageSelection } from './useStageSelection';
import { paintSymmetricDabs } from '../../utils/liveSymmetry';
import { previewRoundEraser, compositeScratchSymmetry } from '../canvas/strokePreview';
import { viewportLayer } from '../canvas/infiniteView';
import { layerPresentation } from './layerPresentation';
import { symmetryCopies } from '../../utils/symmetry';
import { Stroke, type DrawingLayer } from '../../types/harmony';
import {
  renderStroke,
  canRenderLiveIncremental,
  liveIncrementalUsesScratch,
  createLiveDabState,
  renderLiveStrokeIncremental,
  getEffectiveCelSourceFrame,
  getEffectiveFrameStrokes,
  getInterpolatedLayerTransform
} from '../../utils/canvasRenderer';
import { traceSelectionPath } from '../../utils/selectionUtils';
import { invalidateRibbonAppend, paintRibbonAppend } from '../../utils/ribbonAppend';
export function createLayerPainter(
  { scene, bucket, gesture, transformState, surfaces, selection }: Inputs,
  {
    ordered,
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
  const {
    liveGeometry,
    liveStrokeIdRef,
    liveStrokeRenderedCountRef,
    liveStrokeCanvasRef,
    liveDabStateRef,
    symmetryDabs,
    imageTick
  } = surfaces;
  const present = layerPresentation(scene, surfaces, selection, canvasWidth, canvasHeight, layerBuffer, viewport, !!snapshot);

  let sharedCutPath: Path2D | undefined;
  const drawRawLayer = (
    targetCtx: CanvasRenderingContext2D,
    layer: (typeof ordered)[number],
    compositeOp: GlobalCompositeOperation,
    asMask: boolean
  ) => {
    const originals = transformOrigStrokes?.items.get(layer.id);
    const cut = transformCuts?.items.get(layer.id);
    const isCurrent = layer.id === activeLayerId;
    const strokes = getEffectiveFrameStrokes(layer, currentFrame);
    const preview = !snapshot && isCurrent && activeTool === 'paint' && !isPlaying ? bucketMask : null;
    if (strokes.length === 0 && layer.id !== scene.orderedPaperId && !(isCurrent && draftStroke) && !preview) return;
    const celSourceFrame = getEffectiveCelSourceFrame(layer, currentFrame) || currentFrame;
    const baseCacheKey = `${layer.id}:${celSourceFrame}:base`;

    const kf = getInterpolatedLayerTransform(layer, currentFrame);
    const view = viewport ? viewportLayer(viewport, worldWidth, worldHeight, kf) : undefined;
    const paint = view?.paint ?? renderStroke;
    const base = () => getCachedLayerBitmap(baseCacheKey, strokes, undefined, view);
    let sourceCanvas: HTMLCanvasElement;
    if (isCurrent && liquifySessionRef.current) {
      sourceCanvas = liquifySessionRef.current.canvas;
    } else if (transformActive && (cut || originals)) {
      lctx.clearRect(0, 0, canvasWidth, canvasHeight);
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
    } else if (isCurrent && draftStroke) {
      const effectiveDraft =
        layer.alphaLock && draftStroke.tool !== 'eraser' && draftStroke.tool !== 'erase_poly'
          ? { ...draftStroke, alphaLock: true }
          : draftStroke;
      const canIncremental = !viewport && canRenderLiveIncremental(effectiveDraft) && !shiftLineAxisRef.current;

      if (canIncremental) {
        invalidateDraft(layerBuffer);
        const usesScratch = liveIncrementalUsesScratch(effectiveDraft);
        const geometry = liveGeometry.current;
        const isNewStroke =
          !geometry ||
          geometry.settings !== symmetrySettings ||
          geometry.mode !== symmetryMode ||
          geometry.width !== worldWidth ||
          geometry.height !== worldHeight ||
          liveStrokeIdRef.current !== effectiveDraft.id ||
          liveStrokeRenderedCountRef.current > effectiveDraft.points.length;

        if (isNewStroke)
          liveGeometry.current = {
            settings: symmetrySettings,
            mode: symmetryMode,
            width: worldWidth,
            height: worldHeight
          };
        if (usesScratch) {
          // Non-compounding incremental brushes (Line.sut / Binary with opacity < 1):
          // stamp incrementally at alpha=1 on liveStrokeCanvas, then composite ONCE at stroke.opacity!
          if (!liveStrokeCanvasRef.current) {
            liveStrokeCanvasRef.current = document.createElement('canvas');
          }
          const lsCanvas = liveStrokeCanvasRef.current;
          if (lsCanvas.width !== canvasWidth || lsCanvas.height !== canvasHeight) {
            lsCanvas.width = canvasWidth;
            lsCanvas.height = canvasHeight;
            liveStrokeIdRef.current = null;
            liveStrokeRenderedCountRef.current = 0;
          }
          const previous = liveStrokeRenderedCountRef.current;
          const lsCtx = lsCanvas.getContext('2d');
          if (lsCtx) {
            if (isNewStroke || liveStrokeIdRef.current !== effectiveDraft.id) {
              lsCtx.clearRect(0, 0, canvasWidth, canvasHeight);
              liveStrokeIdRef.current = effectiveDraft.id;
              liveDabStateRef.current = createLiveDabState();
              symmetryDabs.current = [];
              liveStrokeRenderedCountRef.current = 0;
            }
            if (effectiveDraft.points.length > liveStrokeRenderedCountRef.current) {
              renderLiveStrokeIncremental(lsCtx, effectiveDraft, liveDabStateRef.current, true);
              liveStrokeRenderedCountRef.current = effectiveDraft.points.length;
            }
          }

          const clipped = !isNewStroke && lsCtx && symmetryMode === 'none' &&
            clipDabAppend(lctx, effectiveDraft, previous);
          try {
            lctx.clearRect(0, 0, canvasWidth, canvasHeight);
            if (strokes.length) lctx.drawImage(base(), 0, 0);
            compositeScratchSymmetry(lctx, lsCanvas, effectiveDraft,
              symmetryMode === 'none' ? null : symmetrySettings,
              worldWidth, worldHeight, layer.alphaLock);
          } finally {
            if (clipped) lctx.restore();
          }
        } else {
          // Direct O(1) incremental stamping onto layerBuffer (ZERO per-frame clear/base-copy, 100% pixel-identical!)
          if (isNewStroke) {
            lctx.clearRect(0, 0, canvasWidth, canvasHeight);
            if (strokes.length > 0) {
              const baseBmp = base();
              lctx.drawImage(baseBmp, 0, 0);
            }
            liveStrokeIdRef.current = effectiveDraft.id;
            liveDabStateRef.current = createLiveDabState();
            symmetryDabs.current = [];
            liveStrokeRenderedCountRef.current = 0;
          }
          if (effectiveDraft.points.length > liveStrokeRenderedCountRef.current) {
            renderLiveStrokeIncremental(lctx, effectiveDraft, liveDabStateRef.current, false);
            if (symmetryMode !== 'none') {
              paintSymmetricDabs(lctx, effectiveDraft, symmetrySettings, worldWidth, worldHeight, symmetryDabs.current);
            }
            liveStrokeRenderedCountRef.current = effectiveDraft.points.length;
          }
        }
        sourceCanvas = layerBuffer;
      } else if (!view && !snapshot && symmetryMode === 'none' && !shiftLineAxisRef.current &&
          paintRibbonAppend(lctx, effectiveDraft, () => strokes.length ? base() : null,
            `${baseCacheKey}:${strokes.length}:${imageTick}`)) {
        // Append-only ribbon: only the new segment was repainted/recomposited.
        invalidateDraft(layerBuffer);
        liveStrokeIdRef.current = null;
        liveStrokeRenderedCountRef.current = 0;
        sourceCanvas = layerBuffer;
      } else {
        // Exact 100% WYSIWYG rendering via renderStroke for Sketch.sut, Opacity Pen, Blur/Smudge, Shapes,
        // plus ribbon strokes under symmetry, viewport transforms or selection clips!
        invalidateRibbonAppend(layerBuffer);
        liveStrokeIdRef.current = null;
        liveStrokeRenderedCountRef.current = 0;
        // With one cache slot, another layer can evict the active cel between samples.
        const retainPatch = !snapshot && ordered.length > 1 &&
          layerCacheCapacity(canvasWidth, canvasHeight, scene.isEcoMode) === 1;
        restoreDraft(lctx, effectiveDraft, strokes, imageTick, base, symmetryMode === 'none', retainPatch, view);
        if (view || symmetryMode !== 'none' || !previewRoundEraser(lctx, effectiveDraft)) {
          if (view) view.paintLive(lctx, effectiveDraft);
          else renderStroke(lctx, effectiveDraft, undefined, 1, true);
        }
        if (symmetryMode !== 'none') {
          for (const copy of symmetryCopies(effectiveDraft, symmetrySettings, worldWidth, worldHeight))
            paint(lctx, copy);
        }
        sourceCanvas = layerBuffer;
      }
    } else if (preview) {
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

    present(targetCtx, layer, strokes, sourceCanvas, kf, compositeOp, asMask, isCurrent, view?.key);
  };

  return drawRawLayer;
}
