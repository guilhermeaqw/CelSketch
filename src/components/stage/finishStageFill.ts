import { commitLassoFill, fillPaths, smartUnion } from './fillSymmetry';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageScene } from './useStageScene';
import type { useStageSelection } from './useStageSelection';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageFeedback } from './useStageFeedback';
import { performEncloseAndFill, performSmartBrushFill } from '../../utils/smartFill';
import { getCachedImage } from '../../utils/layerResolver';

export function finishStageFill(
  scene: Pick<ReturnType<typeof useStageScene>,
    'symmetryMode' | 'symmetrySettings' | 'captureTimelapseStep' | 'encloseMode' | 'layers' | 'activeLayerId' | 'bucketReference' |
    'currentFrame' | 'canvasWidth' | 'canvasHeight' | 'activeColor' | 'bucketTolerance' |
    'bucketExpand' | 'bucketCloseGap' | 'encloseBridgeLines' | 'encloseAutoRescueGap' |
    'pushRecentColor' | 'addStroke' | 'activeArtLayer' | 'activeSwatch' | 'brushOpacity' | 'bucketBehind'>,
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'enclosePointsRef' | 'encloseActiveRef' | 'setIsDrawing'>,
  selection: Pick<ReturnType<typeof useStageSelection>, 'lassoClosed' | 'selectionPolys' | 'lassoInverted' |
    'freeLasso' | 'setLassoPoints'>,
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'layerBitmapCacheRef' | 'scheduleLivePaint'>,
  showFillToast: ReturnType<typeof useStageFeedback>['showFillToast'],
  mode: 'enclosefill' | 'lassofill'
) {
  const { enclosePointsRef, encloseActiveRef, setIsDrawing } = gesture;
  const { lassoClosed, selectionPolys, lassoInverted, freeLasso, setLassoPoints } = selection;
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
      void smartUnion(fillPaths(poly, scene), path =>
        encloseMode === 'brush' || poly.length < 3
          ? performSmartBrushFill(
              layers,
              activeLayerId,
              bucketReference,
              currentFrame,
              canvasWidth,
              canvasHeight,
              path,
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
            path,
            activeColor,
            bucketTolerance,
            bucketExpand,
            bucketCloseGap,
            encloseBridgeLines,
            lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
            lassoInverted,
            encloseAutoRescueGap
          ), outcome => {
        if (outcome.fill) {
          const fillRes = outcome.fill;
          const applied = addStroke(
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
          if (applied !== false) {
            getCachedImage(fillRes.dataUrl);
            for (const key of Array.from(layerBitmapCacheRef.current.keys())) {
              if (key.startsWith(`${activeLayerId}:`)) {
                layerBitmapCacheRef.current.delete(key);
              }
            }
            pushRecentColor(activeColor);
            captureTimelapseStep();
            showFillToast(outcome.message, true);
          }
        } else {
          showFillToast(outcome.message, false);
        }
      }, () => showFillToast('Preenchimento cancelado.', false));
    }
    scheduleLivePaint();
    return;
  }
  const polygon = freeLasso.current ?? [];
  freeLasso.current = null;
  setIsDrawing(false);
  commitLassoFill(scene, polygon, lassoClosed ? selectionPolys : undefined, lassoInverted);
  setLassoPoints([]);
}
