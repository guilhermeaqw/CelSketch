import type { useStrokeSession } from './useStrokeSession';
import { getCameraFrameCorners, getInterpolatedCamera } from '../../utils/cameraUtils';
import type { DrawingLayer, Point } from '../../types/harmony';

export function beginCameraDrag(
  activeLayerObj: DrawingLayer, currentFrame: number, canvasWidth: number, canvasHeight: number,
  zoom: number, pt: Point, cameraDragRef: ReturnType<typeof useStrokeSession>['cameraDragRef']
) {
  const cam = getInterpolatedCamera(activeLayerObj, currentFrame, false);
  const corners = getCameraFrameCorners(cam, canvasWidth, canvasHeight);
  const handleTol = 16 / zoom;

  // 1. Top circular rotation handle
  if (Math.hypot(pt.x - corners.rotHandle.x, pt.y - corners.rotHandle.y) <= handleTol) {
    cameraDragRef.current = {
      layerId: activeLayerObj.id,
      mode: 'rotate',
      startPt: pt,
      origX: cam.x,
      origY: cam.y,
      origZoom: cam.zoom,
      origRot: cam.rotation,
      startDist: 1,
      startAngle: Math.atan2(pt.y - corners.center.y, pt.x - corners.center.x),
      undoPushed: false
    };
    return;
  }

  // 2. Any of the 4 corner handles -> smooth proportional camera zoom!
  const hitCorner = [corners.tl, corners.tr, corners.br, corners.bl].some(
    (c) => Math.hypot(pt.x - c.x, pt.y - c.y) <= handleTol
  );
  if (hitCorner) {
    cameraDragRef.current = {
      layerId: activeLayerObj.id,
      mode: 'zoom',
      startPt: pt,
      origX: cam.x,
      origY: cam.y,
      origZoom: cam.zoom,
      origRot: cam.rotation,
      startDist: Math.max(10, Math.hypot(pt.x - corners.center.x, pt.y - corners.center.y)),
      startAngle: 0,
      undoPushed: false
    };
    return;
  }

  // 3. Drag anywhere on stage while Camera layer is selected -> pan camera position (X, Y) smoothly!
  cameraDragRef.current = {
    layerId: activeLayerObj.id,
    mode: 'move',
    startPt: pt,
    origX: cam.x,
    origY: cam.y,
    origZoom: cam.zoom,
    origRot: cam.rotation,
    startDist: 1,
    startAngle: 0,
    undoPushed: false
  };
}
