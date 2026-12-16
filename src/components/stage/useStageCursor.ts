import type { useStageTransform } from './useStageTransform';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { usePaintGuard } from './usePaintGuard';
import type { useStudyPreview } from './useStudyPreview';
import type { useStageFeedback } from './useStageFeedback';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageCrop } from './useStageCrop';
import { getCropCursor, getTransformCursor } from '../canvas/transformHelpers';
import { useEffect } from 'react';
import { getActiveCameraLayer, getInterpolatedCamera } from '../../utils/cameraUtils';
type Inputs = {
  transformState: Pick<
    ReturnType<typeof useStageTransform>,
    'transformActive' | 'activeTransformHandle' | 'hoverTransformHandle'
  >;
  scene: ReturnType<typeof useStageScene>;
  gesture: Pick<
    ReturnType<typeof useStrokeSession>,
    'altHeld' | 'dHeld' | 'spaceHeld' | 'rHeld' | 'isPanning' | 'isRotating'
  >;
  blocking: Pick<ReturnType<typeof usePaintGuard>, 'paintBlock'>;
  studyView: Pick<ReturnType<typeof useStudyPreview>, 'editingStudy'>;
  feedback: Pick<
    ReturnType<typeof useStageFeedback>,
    | 'brushRingRef'
    | 'cursorInsideCanvasRef'
    | 'lastCursorLocalRef'
    | 'prevToolSizesRef'
    | 'setBrushSizeHud'
    | 'brushSizeHudTimerRef'
  >;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'containerRef'>;
  crop: Pick<ReturnType<typeof useStageCrop>, 'activeCropHandle' | 'hoverCropHandle'>;
};

export function useStageCursor({
  transformState,
  scene,
  gesture,
  blocking,
  studyView,
  feedback,
  surfaces,
  crop
}: Inputs) {
  const { transformActive, activeTransformHandle, hoverTransformHandle } = transformState;
  const {
    cropMode,
    activeTool,
    cameraViewMode,
    layers,
    currentFrame,
    panX,
    panY,
    rotation,
    flipX,
    zoom,
    canvasWidth,
    canvasHeight,
    liquifySize,
    eraserSize,
    brushSize,
    showBrushSizeHud
  } = scene;
  const { altHeld, dHeld, spaceHeld, rHeld, isPanning, isRotating } = gesture;
  const { paintBlock } = blocking;
  const { editingStudy } = studyView;
  const {
    brushRingRef,
    cursorInsideCanvasRef,
    lastCursorLocalRef,
    prevToolSizesRef,
    setBrushSizeHud,
    brushSizeHudTimerRef
  } = feedback;
  const { containerRef } = surfaces;
  const { activeCropHandle, hoverCropHandle } = crop;

  const isEyedropperActive =
    !transformActive &&
    !cropMode &&
    (activeTool === 'eyedropper' ||
      (altHeld &&
        activeTool !== 'lasso' &&
        activeTool !== 'polylasso' &&
        activeTool !== 'polylassofill' &&
        activeTool !== 'rectselect' &&
        activeTool !== 'ellipseselect' &&
        activeTool !== 'magicwand' &&
        activeTool !== 'zoom'));

  const wantsBrushRing =
    !cropMode &&
    !transformActive &&
    !isEyedropperActive &&
    !dHeld &&
    !spaceHeld &&
    !rHeld &&
    !isPanning &&
    !isRotating &&
    (activeTool === 'brush' || activeTool === 'pencil' || activeTool === 'eraser' || activeTool === 'liquify');

  const showBrushRing = wantsBrushRing && !paintBlock;
  const activeCamForCursor = cameraViewMode ? getActiveCameraLayer(layers) : null;
  const activeCamZoomForCursor = activeCamForCursor
    ? Math.max(0.2, Math.min(8, getInterpolatedCamera(activeCamForCursor, currentFrame).zoom || 1))
    : 1;

  let studyTransform = '';
  if (editingStudy) {
    const matrix = new DOMMatrix()
      .translate(panX, panY)
      .rotate(rotation)
      .scale(flipX ? -zoom : zoom, zoom)
      .translate(-canvasWidth / 2, -canvasHeight / 2);
    if (activeCamForCursor) {
      const camera = getInterpolatedCamera(activeCamForCursor, currentFrame);
      matrix
        .translateSelf(canvasWidth / 2, canvasHeight / 2)
        .scaleSelf(activeCamZoomForCursor)
        .rotateSelf(-camera.rotation)
        .translateSelf(-canvasWidth / 2 - camera.x, -canvasHeight / 2 - camera.y);
    }
    studyTransform = matrix.toString();
  }
  const brushRingDiameter = Math.max(
    4,
    (activeTool === 'liquify' ? liquifySize : activeTool === 'eraser' ? eraserSize : brushSize) *
      zoom *
      activeCamZoomForCursor
  );

  // Keep live brush cursor ring concentrically centered when resizing via [ / ] without moving pointer
  useEffect(() => {
    if (brushRingRef.current && cursorInsideCanvasRef.current && lastCursorLocalRef.current) {
      brushRingRef.current.style.opacity = '1';
      const { x, y } = lastCursorLocalRef.current;
      brushRingRef.current.style.transform = `translate3d(${x - brushRingDiameter / 2}px, ${y - brushRingDiameter / 2}px, 0)`;
    }
  }, [brushRingDiameter, showBrushRing]);

  // Clear visual feedback HUD (scaled ring + pixel size badge) whenever brush/eraser/liquify size changes
  useEffect(() => {
    const prev = prevToolSizesRef.current;
    prevToolSizesRef.current = { brush: brushSize, eraser: eraserSize, liquify: liquifySize };
    if (!prev || !showBrushSizeHud) return;

    let label = 'Pincel';
    let px = brushSize;
    if (liquifySize !== prev.liquify) {
      label = 'Liquify';
      px = liquifySize;
    } else if (eraserSize !== prev.eraser) {
      label = 'Borracha';
      px = eraserSize;
    } else if (brushSize !== prev.brush) {
      label = activeTool === 'pencil' ? 'Lápis' : 'Pincel';
      px = brushSize;
    } else {
      return;
    }

    const rect = containerRef.current?.getBoundingClientRect();
    const w = rect?.width || 800;
    const h = rect?.height || 600;
    const pos =
      cursorInsideCanvasRef.current && lastCursorLocalRef.current ? lastCursorLocalRef.current : { x: w / 2, y: h / 2 };
    const diameter = Math.max(4, px * zoom * activeCamZoomForCursor);

    setBrushSizeHud({
      label,
      px: Math.round(px),
      diameter,
      x: pos.x,
      y: pos.y
    });
    if (brushSizeHudTimerRef.current !== null) window.clearTimeout(brushSizeHudTimerRef.current);
    brushSizeHudTimerRef.current = window.setTimeout(() => {
      setBrushSizeHud(null);
      brushSizeHudTimerRef.current = null;
    }, 850);
  }, [brushSize, eraserSize, liquifySize, showBrushSizeHud, zoom, activeCamZoomForCursor, activeTool]);

  const eyedropperCursor = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m2 22 1-1h3l9-9' stroke='%23000000' stroke-width='3.5'/%3E%3Cpath d='m2 22 1-1h3l9-9'/%3E%3Cpath d='M3 21v-3l9-9' stroke='%23000000' stroke-width='3.5'/%3E%3Cpath d='M3 21v-3l9-9'/%3E%3Cpath d='m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z' fill='%233a86ff' stroke='%23000000' stroke-width='1.5'/%3E%3C/svg%3E") 2 22, crosshair`;

  const cursorStyle = cropMode
    ? getCropCursor(activeCropHandle || hoverCropHandle)
    : transformActive
      ? getTransformCursor(activeTransformHandle || hoverTransformHandle)
      : dHeld
        ? 'pointer'
        : isEyedropperActive
          ? eyedropperCursor
          : rHeld
            ? isRotating
              ? 'grabbing'
              : 'grab'
            : activeTool === 'hand' || spaceHeld
              ? isPanning
                ? 'grabbing'
                : 'grab'
              : activeTool === 'zoom'
                ? 'zoom-in'
                : paintBlock && !editingStudy && (wantsBrushRing || activeTool === 'paint')
                  ? 'not-allowed'
                  : showBrushRing
                    ? 'none'
                    : 'crosshair';

  return { brushRingDiameter, cursorStyle, isEyedropperActive, studyTransform, activeCamZoomForCursor, showBrushRing };
}
