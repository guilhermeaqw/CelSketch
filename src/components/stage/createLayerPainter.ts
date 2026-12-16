import type { useStageScene } from './useStageScene';
import type { useStageBucket } from './useStageBucket';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageSelection } from './useStageSelection';
import { paintSymmetricDabs } from '../../utils/liveSymmetry';
import { previewRoundEraser, compositeScratchSymmetry } from '../canvas/strokePreview';
import { viewportLayer } from '../canvas/infiniteView';
import { applyTonalCurve } from '../../utils/tonalCurve';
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
  getLayerEffectiveOpacity,
  getInterpolatedLayerTransform
} from '../../utils/canvasRenderer';
import { applyHslToCanvas, isNoopHsv } from '../../utils/hsvUtils';
import { applyLevelsToCanvas, isNoopLevels } from '../../utils/levelsUtils';
import { applyBlurToCanvas, isNoopBlur } from '../../utils/blurUtils';
import { traceSelectionPath } from '../../utils/selectionUtils';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  bucket: Pick<ReturnType<typeof useStageBucket>, 'bucketMask'>;
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'liquifySessionRef' | 'shiftLineAxisRef'>;
  transformState: Pick<
    ReturnType<typeof useStageTransform>,
    | 'transformActive'
    | 'transformCuts'
    | 'transformOrigBounds'
    | 'transformQuad'
    | 'mapStrokesToQuad'
    | 'transformOrigStrokes'
  >;
  surfaces: ReturnType<typeof useStageSurfaces>;
  selection: Pick<ReturnType<typeof useStageSelection>, 'lassoClosed' | 'selectionPolys' | 'lassoInverted'>;
};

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
    brushOpacity,
    layers,
    lightTable,
    hsvPreview,
    levelsPreview,
    blurPreview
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
    imageTick,
    hsvPreviewCanvasRef,
    hsvPreviewKeyRef,
    hsvPreviewStrokesRef
  } = surfaces;
  const { lassoClosed, selectionPolys, lassoInverted } = selection;

  const drawRawLayer = (
    targetCtx: CanvasRenderingContext2D,
    layer: (typeof ordered)[number],
    compositeOp: GlobalCompositeOperation,
    asMask: boolean
  ) => {
    const cut = transformCuts?.items.get(layer.id);
    const isCurrent = layer.id === activeLayerId;
    const strokes = getEffectiveFrameStrokes(layer, currentFrame);
    const preview = !snapshot && isCurrent && activeTool === 'paint' && !isPlaying ? bucketMask : null;
    if (strokes.length === 0 && !(isCurrent && draftStroke) && !preview) return;
    const celSourceFrame = getEffectiveCelSourceFrame(layer, currentFrame) || currentFrame;
    const baseCacheKey = `${layer.id}:${celSourceFrame}:base`;

    const kf = getInterpolatedLayerTransform(layer, currentFrame);
    const view = viewport ? viewportLayer(viewport, worldWidth, worldHeight, kf) : undefined;
    const paint = view?.paint ?? renderStroke;
    const base = () => getCachedLayerBitmap(baseCacheKey, strokes, undefined, view);
    let sourceCanvas: HTMLCanvasElement;
    if (isCurrent && liquifySessionRef.current) {
      sourceCanvas = liquifySessionRef.current.canvas;
    } else if (transformActive && (transformCuts ? !!cut : isCurrent)) {
      lctx.clearRect(0, 0, canvasWidth, canvasHeight);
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
            traceSelectionPath(lctx, transformCuts.polygons, transformCuts.inverted, canvasWidth, canvasHeight, 0, 0);
            lctx.clip('evenodd');
            lctx.drawImage(original, 0, 0);
            lctx.restore();
          } else {
            const image = cut.image(view ? undefined : original, imageTick);
            paint(lctx, mapStrokesToQuad([image], transformOrigBounds, transformQuad)[0]);
          }
        }
      } else if (transformOrigBounds && transformQuad) {
        for (const st of mapStrokesToQuad(transformOrigStrokes, transformOrigBounds, transformQuad)) paint(lctx, st);
      }
      sourceCanvas = layerBuffer;
    } else if (isCurrent && draftStroke) {
      const effectiveDraft =
        layer.alphaLock && draftStroke.tool !== 'eraser' && draftStroke.tool !== 'erase_poly'
          ? { ...draftStroke, alphaLock: true }
          : draftStroke;
      const canIncremental = !viewport && canRenderLiveIncremental(effectiveDraft) && !shiftLineAxisRef.current;

      if (canIncremental) {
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

          lctx.clearRect(0, 0, canvasWidth, canvasHeight);
          if (strokes.length > 0) {
            const baseBmp = base();
            lctx.drawImage(baseBmp, 0, 0);
          }
          compositeScratchSymmetry(
            lctx,
            lsCanvas,
            effectiveDraft,
            symmetryMode === 'none' ? null : symmetrySettings,
            worldWidth,
            worldHeight,
            layer.alphaLock
          );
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
      } else {
        // Exact 100% WYSIWYG rendering via renderStroke for G-Pen, InkPen, Eraser, Sketch.sut, Opacity Pen, Blur/Smudge, Shapes!
        liveStrokeIdRef.current = null;
        liveStrokeRenderedCountRef.current = 0;
        lctx.clearRect(0, 0, canvasWidth, canvasHeight);
        if (strokes.length > 0) {
          const baseBmp = base();
          lctx.drawImage(baseBmp, 0, 0);
        }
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

    const effOpacity = getLayerEffectiveOpacity(layer, layers, currentFrame, kf.opacity);
    sourceCanvas = applyTonalCurve(sourceCanvas, layer.effects?.curveMid, layer.effects?.curvePoints);
    const lightTableDim = !snapshot && !asMask && lightTable && !isCurrent ? 0.3 : 1;

    const filters: string[] = [];
    if (layer.effects) {
      if (layer.effects.blur > 0) filters.push(`blur(${layer.effects.blur}px)`);
      if (layer.effects.glow > 0) {
        filters.push(`drop-shadow(0 0 ${layer.effects.glow}px ${layer.effects.glowColor})`);
      }
      if (layer.effects.dropShadow) {
        filters.push('drop-shadow(6px 6px 8px rgba(0,0,0,0.45))');
      }
    }
    const activeHsv = isCurrent && hsvPreview && !isNoopHsv(hsvPreview) ? hsvPreview : null;
    const activeLevels = isCurrent && levelsPreview && !isNoopLevels(levelsPreview) ? levelsPreview : null;
    const activeBlur = isCurrent && blurPreview && !isNoopBlur(blurPreview) ? blurPreview : null;
    const activeColorAdj = activeHsv || activeLevels || activeBlur;
    const adjAllFrames = activeHsv
      ? activeHsv.allFrames
      : activeLevels
        ? activeLevels.allFrames
        : activeBlur
          ? activeBlur.allFrames
          : false;
    const hasSelectionHsv = Boolean(activeColorAdj && !adjAllFrames && lassoClosed && selectionPolys.length > 0);

    let hsvFilteredCanvas: HTMLCanvasElement | null = null;
    if (activeColorAdj) {
      const adjSig = activeHsv
        ? `hsv:${activeHsv.h},${activeHsv.s},${activeHsv.v},${activeHsv.colorize ? 1 : 0}`
        : activeLevels
          ? `lvl:${activeLevels.blackPoint},${activeLevels.gamma},${activeLevels.whitePoint},${activeLevels.brightness},${activeLevels.contrast}`
          : `blur:${activeBlur!.mode},${activeBlur!.radius},${activeBlur!.angle},${activeBlur!.direction},${activeBlur!.radialStyle},${activeBlur!.centerX},${activeBlur!.centerY}`;
      const cacheKey = `${view?.key ?? ''}${layer.id}:${currentFrame}:${canvasWidth}x${canvasHeight}:${adjSig}:${strokes.length}:${imageTick}`;
      if (!hsvPreviewCanvasRef.current) {
        hsvPreviewCanvasRef.current = document.createElement('canvas');
      }
      if (
        hsvPreviewKeyRef.current !== cacheKey ||
        hsvPreviewStrokesRef.current !== strokes ||
        sourceCanvas === layerBuffer
      ) {
        if (activeHsv) {
          applyHslToCanvas(sourceCanvas, hsvPreviewCanvasRef.current, activeHsv);
        } else if (activeLevels) {
          applyLevelsToCanvas(sourceCanvas, hsvPreviewCanvasRef.current, activeLevels);
        } else if (activeBlur) {
          applyBlurToCanvas(sourceCanvas, hsvPreviewCanvasRef.current, activeBlur);
        }
        hsvPreviewKeyRef.current = cacheKey;
        hsvPreviewStrokesRef.current = strokes;
      }
      hsvFilteredCanvas = hsvPreviewCanvasRef.current;
    }

    const clipSelectedRegion = (c: CanvasRenderingContext2D) => {
      traceSelectionPath(c, selectionPolys, lassoInverted, canvasWidth, canvasHeight);
      c.clip('evenodd');
    };
    const clipUnselectedRegion = (c: CanvasRenderingContext2D) => {
      traceSelectionPath(c, selectionPolys, !lassoInverted, canvasWidth, canvasHeight);
      c.clip('evenodd');
    };

    targetCtx.save();
    targetCtx.globalAlpha = effOpacity * lightTableDim;
    targetCtx.globalCompositeOperation = compositeOp;
    if (filters.length > 0) {
      targetCtx.filter = filters.join(' ');
    }
    if (hasSelectionHsv) {
      clipUnselectedRegion(targetCtx);
    }
    if (viewport) targetCtx.translate(canvasWidth / 2, canvasHeight / 2);
    else {
      targetCtx.translate(canvasWidth / 2 + kf.x, canvasHeight / 2 + kf.y);
      targetCtx.rotate((kf.rotation * Math.PI) / 180);
      targetCtx.scale(kf.scale, kf.scale);
    }
    targetCtx.drawImage(
      activeColorAdj && !hasSelectionHsv && hsvFilteredCanvas ? hsvFilteredCanvas : sourceCanvas,
      -canvasWidth / 2,
      -canvasHeight / 2
    );
    targetCtx.restore();

    if (hasSelectionHsv && hsvFilteredCanvas) {
      targetCtx.save();
      clipSelectedRegion(targetCtx);
      targetCtx.globalAlpha = effOpacity * lightTableDim;
      targetCtx.globalCompositeOperation = compositeOp;
      if (filters.length > 0) {
        targetCtx.filter = filters.join(' ');
      }
      if (viewport) targetCtx.translate(canvasWidth / 2, canvasHeight / 2);
      else {
        targetCtx.translate(canvasWidth / 2 + kf.x, canvasHeight / 2 + kf.y);
        targetCtx.rotate((kf.rotation * Math.PI) / 180);
        targetCtx.scale(kf.scale, kf.scale);
      }
      targetCtx.drawImage(hsvFilteredCanvas, -canvasWidth / 2, -canvasHeight / 2);
      targetCtx.restore();
    }
  };

  return drawRawLayer;
}
