import type { useStrokeSession } from './useStrokeSession';
import type { useStageScene } from './useStageScene';
import type { useStageSelection } from './useStageSelection';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageFeedback } from './useStageFeedback';
import { performEncloseAndFill, performSmartBrushFill } from '../../utils/smartFill';
import { getCachedImage } from '../../utils/layerResolver';

export function finishStageFill(
  scene: Pick<ReturnType<typeof useStageScene>,
    'captureTimelapseStep' | 'encloseMode' | 'layers' | 'activeLayerId' | 'bucketReference' |
    'currentFrame' | 'canvasWidth' | 'canvasHeight' | 'activeColor' | 'bucketTolerance' |
    'bucketExpand' | 'bucketCloseGap' | 'encloseBridgeLines' | 'encloseAutoRescueGap' |
    'pushRecentColor' | 'addStroke' | 'activeArtLayer' | 'activeSwatch' | 'brushOpacity' | 'bucketBehind'>,
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'enclosePointsRef' | 'encloseActiveRef' | 'setIsDrawing'>,
  selection: Pick<ReturnType<typeof useStageSelection>, 'lassoClosed' | 'selectionPolys' | 'lassoInverted' |
    'freeLasso' | 'setLassoPoints' | 'setLassoClosed'>,
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'layerBitmapCacheRef' | 'scheduleLivePaint'>,
  showFillToast: ReturnType<typeof useStageFeedback>['showFillToast'],
  mode: 'enclosefill' | 'lassofill'
) {
  const { enclosePointsRef, encloseActiveRef, setIsDrawing } = gesture;
  const { lassoClosed, selectionPolys, lassoInverted, freeLasso, setLassoPoints, setLassoClosed } = selection;
  const { layerBitmapCacheRef, scheduleLivePaint } = surfaces;
  const {
    captureTimelapseStep,
    encloseMode,
    layers,
    activeLayerId,
    bucketReference,
    currentFrame,
    canvasWidth,
    canvasHeight,
    activeColor,
    bucketTolerance,
    bucketExpand,
    bucketCloseGap,
    encloseBridgeLines,
    encloseAutoRescueGap,
    pushRecentColor,
    addStroke,
    activeArtLayer,
    activeSwatch,
    brushOpacity,
    bucketBehind,
  } = scene;
  if (mode === 'enclosefill') {
    const poly = enclosePointsRef.current;
    enclosePointsRef.current = [];
    encloseActiveRef.current = false;
    setIsDrawing(false);
    if (poly.length >= 1) {
      const outcome =
        encloseMode === 'brush' || poly.length < 3
          ? performSmartBrushFill(
              layers,
              activeLayerId,
              bucketReference,
              currentFrame,
              canvasWidth,
              canvasHeight,
              poly,
              activeColor,
              bucketTolerance,
              bucketExpand,
              bucketCloseGap,
              lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
              lassoInverted
            )
          : performEncloseAndFill(
            layers,
            activeLayerId,
            bucketReference,
            currentFrame,
            canvasWidth,
            canvasHeight,
            poly,
            activeColor,
            bucketTolerance,
            bucketExpand,
            bucketCloseGap,
            encloseBridgeLines,
            lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
            lassoInverted,
            encloseAutoRescueGap
          );
      if (outcome.fill) {
        const fillRes = outcome.fill;
        getCachedImage(fillRes.dataUrl);
        for (const key of Array.from(layerBitmapCacheRef.current.keys())) {
          if (key.startsWith(`${activeLayerId}:`)) {
            layerBitmapCacheRef.current.delete(key);
          }
        }
        pushRecentColor(activeColor);
        addStroke(
          {
            id: `st-enclose-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            tool: 'image',
            artLayer: activeArtLayer,
            swatchId: activeSwatch.id,
            color: activeColor,
            size: 1,
            opacity: brushOpacity,
            smoothing: 0,
            points: [{ x: fillRes.x, y: fillRes.y }],
            imageDataUrl: fillRes.dataUrl,
            imageX: fillRes.x,
            imageY: fillRes.y,
            imageW: fillRes.w,
            imageH: fillRes.h
          },
          bucketBehind
        );
        captureTimelapseStep();
        showFillToast(outcome.message, true);
      } else {
        showFillToast(outcome.message, false);
      }
    }
    scheduleLivePaint();
    return;
  }
  const polygon = freeLasso.current ?? [];
  freeLasso.current = null;
  setIsDrawing(false);
  if (polygon.length >= 3) {
    pushRecentColor(activeColor);
    addStroke({
      id: `st-lfill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tool: 'fill',
      artLayer: activeArtLayer,
      swatchId: activeSwatch.id,
      color: activeColor,
      size: 1,
      opacity: brushOpacity,
      smoothing: 0,
      points: polygon.map((p) => ({ x: p.x, y: p.y })),
      filled: true
    });
    captureTimelapseStep();
  }
  setLassoPoints([]);
  setLassoClosed(false);
}
