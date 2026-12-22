import { outlined } from '../../utils/layerOutline';
import { onWhite } from '../../utils/orderedPaper';
import { applyHslToCanvas, isNoopHsv } from '../../utils/hsvUtils';
import { applyLevelsToCanvas, isNoopLevels } from '../../utils/levelsUtils';
import { applyBlurToCanvas, isNoopBlur } from '../../utils/blurUtils';
import { traceSelectionPath } from '../../utils/selectionUtils';
import { applyTonalCurve } from '../../utils/tonalCurve';
import { getLayerEffectiveOpacity, type getInterpolatedLayerTransform } from '../../utils/canvasRenderer';
import { filterTargetIds } from '../../store/filterTargets';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import type { useStageScene } from './useStageScene';
import type { useStageSelection } from './useStageSelection';
import type { useStageSurfaces } from './useStageSurfaces';

export function layerPresentation(
  scene: ReturnType<typeof useStageScene>,
  surfaces: ReturnType<typeof useStageSurfaces>,
  selection: Pick<ReturnType<typeof useStageSelection>, 'lassoClosed' | 'selectionPolys' | 'lassoInverted'>,
  canvasWidth: number, canvasHeight: number, layerBuffer: HTMLCanvasElement,
  viewport: DOMMatrix | null, snapshot: boolean
) {
  const { layers, currentFrame, lightTable, hsvPreview, levelsPreview, blurPreview } = scene;
  const { imageTick, hsvPreviewCacheRef } = surfaces;
  const filterTargets = (hsvPreview || levelsPreview)
    ? filterTargetIds(layers, scene.activeLayerId, scene.selectedLayerIds)
    : null;
  const { lassoClosed, selectionPolys, lassoInverted } = selection;
  return function present(
    targetCtx: CanvasRenderingContext2D, layer: DrawingLayer, strokes: Stroke[],
    sourceCanvas: HTMLCanvasElement, kf: ReturnType<typeof getInterpolatedLayerTransform>,
    compositeOp: GlobalCompositeOperation, asMask: boolean, isCurrent: boolean, viewKey?: string
  ) {
    const effOpacity = getLayerEffectiveOpacity(layer, layers, currentFrame, kf.opacity);
    if (scene.orderedPaperId && layer.id === scene.orderedPaperId) sourceCanvas = onWhite(sourceCanvas);
    const rawSource = sourceCanvas;
    sourceCanvas = applyTonalCurve(sourceCanvas, layer.effects?.curveMid, layer.effects?.curvePoints);
    const lightTableDim = !snapshot && !asMask && lightTable && !isCurrent ? 0.3 : 1;

    const effects = layer.effects;
    const outlineKey=effects?.outline?.enabled && !isCurrent && !snapshot && !viewport && rawSource===sourceCanvas &&
      !scene.hsvPreview && !scene.levelsPreview && !scene.blurPreview && !scene.isPlaying &&
      !scene.lightTable && !scene.cameraViewMode && scene.orderedPaperId!==layer.id && sourceCanvas!==layerBuffer
      ? {strokes,effects,tick:imageTick,view:viewKey,eco:scene.isEcoMode} : undefined;
    const outlineScale=viewport ? Math.hypot(viewport.a,viewport.b)*Math.abs(kf.scale) : 1;
    let filter = '';
    if (effects) {
      if (effects.blur > 0) filter = `blur(${effects.blur}px)`;
      if (effects.glow > 0) {
        if (filter) filter += ' ';
        filter += `drop-shadow(0 0 ${effects.glow}px ${effects.glowColor})`;
      }
      if (effects.dropShadow) {
        if (filter) filter += ' ';
        filter += 'drop-shadow(6px 6px 8px rgba(0,0,0,0.45))';
      }
    }
    const activeHsv = filterTargets?.has(layer.id) && hsvPreview && !isNoopHsv(hsvPreview) ? hsvPreview : null;
    const activeLevels = filterTargets?.has(layer.id) && levelsPreview && !isNoopLevels(levelsPreview) ? levelsPreview : null;
    const activeBlur = isCurrent && blurPreview && !isNoopBlur(blurPreview) ? blurPreview : null;
    const activeColorAdj = activeHsv || activeLevels || activeBlur;
    const adjAllFrames = activeHsv
      ? activeHsv.allFrames
      : activeLevels
        ? activeLevels.allFrames
        : activeBlur
          ? activeBlur.allFrames
          : false;
    const hasSelectionHsv = Boolean(activeColorAdj && !adjAllFrames && lassoClosed && selectionPolys.length > 0 && (filterTargets?.size ?? 0) <= 1);

    let hsvFilteredCanvas: HTMLCanvasElement | null = null;
    if (activeBlur && !snapshot && !viewport && canvasWidth * canvasHeight > 4_000_000) {
      const key = [layer.id,currentFrame,imageTick,canvasWidth,canvasHeight,JSON.stringify(activeBlur)].join(':');
      hsvFilteredCanvas = surfaces.blurJob.get(sourceCanvas,strokes,key,activeBlur,
        () => surfaces.drawStageRef.current?.()) ?? null;
    } else if (activeColorAdj) {
      const adjSig = activeHsv
        ? `hsv:${activeHsv.h},${activeHsv.s},${activeHsv.v},${activeHsv.colorize ? 1 : 0}`
        : activeLevels
          ? `lvl:${activeLevels.blackPoint},${activeLevels.gamma},${activeLevels.whitePoint},${activeLevels.brightness},${activeLevels.contrast}`
          : `blur:${activeBlur!.mode},${activeBlur!.radius},${activeBlur!.angle},${activeBlur!.direction},${activeBlur!.radialStyle},${activeBlur!.centerX},${activeBlur!.centerY}`;
      const cacheKey = `${viewKey ?? ''}${layer.id}:${currentFrame}:${canvasWidth}x${canvasHeight}:${adjSig}:${strokes.length}:${imageTick}`;
      let entry = hsvPreviewCacheRef.current.get(layer.id);
      if (entry) {
        hsvPreviewCacheRef.current.delete(layer.id);
        hsvPreviewCacheRef.current.set(layer.id, entry);
      } else {
        entry = { canvas: document.createElement('canvas'), key: '', strokes: null };
        hsvPreviewCacheRef.current.set(layer.id, entry);
        // Bound preview surfaces to ~64 MiB total, evicting oldest first.
        const cap = Math.max(1, Math.floor((64 * 1024 * 1024) / Math.max(1, canvasWidth * canvasHeight * 4)));
        while (hsvPreviewCacheRef.current.size > cap) {
          const oldest = hsvPreviewCacheRef.current.keys().next().value as string;
          const evicted = hsvPreviewCacheRef.current.get(oldest);
          if (evicted) evicted.canvas.width = evicted.canvas.height = 0;
          hsvPreviewCacheRef.current.delete(oldest);
        }
      }
      if (entry.key !== cacheKey || entry.strokes !== strokes || sourceCanvas === layerBuffer) {
        if (activeHsv) {
          applyHslToCanvas(sourceCanvas, entry.canvas, activeHsv);
        } else if (activeLevels) {
          applyLevelsToCanvas(sourceCanvas, entry.canvas, activeLevels);
        } else if (activeBlur) {
          applyBlurToCanvas(sourceCanvas, entry.canvas, activeBlur);
        }
        entry.key = cacheKey;
        entry.strokes = strokes;
      }
      hsvFilteredCanvas = entry.canvas;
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
    if (filter) {
      targetCtx.filter = filter;
    }
    if (hasSelectionHsv && hsvFilteredCanvas) {
      clipUnselectedRegion(targetCtx);
    }
    if (viewport) targetCtx.translate(canvasWidth / 2, canvasHeight / 2);
    else {
      targetCtx.translate(canvasWidth / 2 + kf.x, canvasHeight / 2 + kf.y);
      targetCtx.rotate((kf.rotation * Math.PI) / 180);
      targetCtx.scale(kf.scale, kf.scale);
    }
    targetCtx.drawImage(
      outlined(activeColorAdj && !hasSelectionHsv && hsvFilteredCanvas ? hsvFilteredCanvas : sourceCanvas,effects?.outline,outlineScale,outlineKey),
      -canvasWidth / 2,
      -canvasHeight / 2, canvasWidth, canvasHeight
    );
    targetCtx.restore();

    if (hasSelectionHsv && hsvFilteredCanvas) {
      targetCtx.save();
      clipSelectedRegion(targetCtx);
      targetCtx.globalAlpha = effOpacity * lightTableDim;
      targetCtx.globalCompositeOperation = compositeOp;
      if (filter) {
        targetCtx.filter = filter;
      }
      if (viewport) targetCtx.translate(canvasWidth / 2, canvasHeight / 2);
      else {
        targetCtx.translate(canvasWidth / 2 + kf.x, canvasHeight / 2 + kf.y);
        targetCtx.rotate((kf.rotation * Math.PI) / 180);
        targetCtx.scale(kf.scale, kf.scale);
      }
      targetCtx.drawImage(outlined(hsvFilteredCanvas,effects?.outline,outlineScale), -canvasWidth / 2, -canvasHeight / 2, canvasWidth, canvasHeight);
      targetCtx.restore();
    }
  };
}
