import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSelection } from './useStageSelection';
import type { usePaintGuard } from './usePaintGuard';
import type { useStageSurfaces } from './useStageSurfaces';
import type { createPaintPress } from './createPaintPress';
import { applyLiquifyStrokeSegment, createLiquifySession } from '../../utils/liquifyUtils';
import React from 'react';
import { Point } from '../../types/harmony';
import { getEffectiveFrameStrokes } from '../../utils/canvasRenderer';
import { performMagicWandPolygon } from '../../utils/floodFill';
import { isPointInSelection } from '../../utils/selectionUtils';
import { getCameraFrameCorners, getInterpolatedCamera } from '../../utils/cameraUtils';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  gesture: Pick<
    ReturnType<typeof useStrokeSession>,
    'cameraDragRef' | 'liquifySessionRef' | 'liquifyLastPtRef' | 'setIsDrawing'
  >;
  selection: ReturnType<typeof useStageSelection>;
  blocking: Pick<ReturnType<typeof usePaintGuard>, 'paintBlock' | 'setBlockedHint'>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'scheduleLivePaint'>;
  startPaint: ReturnType<typeof createPaintPress>;
};

export function createToolPress({ scene, gesture, selection, blocking, surfaces, startPaint }: Inputs) {
  const {
    layers,
    activeLayerId,
    cameraViewMode,
    currentFrame,
    canvasWidth,
    canvasHeight,
    zoom,
    activeTool,
    bucketReference,
    bucketTolerance,
    bucketExpand,
    bucketCloseGap,
    liquifyMode,
    liquifySize,
    liquifyStrength,
    pushUndoSnapshot
  } = scene;
  const { cameraDragRef, liquifySessionRef, liquifyLastPtRef, setIsDrawing } = gesture;
  const {
    closeLassoAndSelect,
    setSelectionPolys,
    setLassoPoints,
    setLassoClosed,
    setLassoInverted,
    setSelectedStrokeIds,
    lassoClosed,
    selectionPolys,
    lassoInverted,
    lassoPoints,
    selectedStrokeIds,
    setIsDraggingSelection,
    setDragLastPt,
    selectionOpModeRef,
    setSelectShapeStart,
    setLassoCursor,
    commitPolyFill,
    freeLasso
  } = selection;
  const { paintBlock, setBlockedHint } = blocking;
  const { scheduleLivePaint } = surfaces;
  return (e: React.PointerEvent<HTMLCanvasElement>, pt: Point) => {
    const activeLayerObj = layers.find((l) => l.id === activeLayerId);
    if (
      activeLayerObj &&
      activeLayerObj.type === 'camera' &&
      activeLayerObj.visible &&
      !activeLayerObj.locked &&
      !cameraViewMode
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
      return;
    }

    // Magic Wand (Varinha Mágica — W) with Shift=Add, Alt=Subtract, Reference, Tolerance, Close Gap, Expand & Exterior Detection!
    if (activeTool === 'magicwand') {
      const opMode: 'replace' | 'add' | 'subtract' = e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace';
      const wandRes = performMagicWandPolygon(
        layers,
        activeLayerId,
        bucketReference,
        currentFrame,
        canvasWidth,
        canvasHeight,
        pt.x,
        pt.y,
        bucketTolerance,
        bucketExpand,
        bucketCloseGap
      );
      if (wandRes && wandRes.poly.length >= 3) {
        closeLassoAndSelect(wandRes.poly, wandRes.inverted, opMode);
      } else if (opMode === 'replace') {
        setSelectionPolys([]);
        setLassoPoints([]);
        setLassoClosed(false);
        setLassoInverted(false);
        setSelectedStrokeIds([]);
      }
      return;
    }

    // Liquify (Deformação de pixels suave em tempo real — J): Empurrar / Inflar / Comprimir / Girar
    if (activeTool === 'liquify') {
      const activeLayer = layers.find((l) => l.id === activeLayerId);
      if (!activeLayer || paintBlock) {
        setBlockedHint(true);
        return;
      }
      const strokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
      if (strokes.length === 0) return;
      const session = createLiquifySession(
        strokes,
        canvasWidth,
        canvasHeight,
        lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
        lassoInverted
      );
      if (!session) return;
      if (liquifySessionRef.current) {
        liquifySessionRef.current.canvas.width = 0;
        liquifySessionRef.current.canvas.height = 0;
      }
      liquifySessionRef.current = session;
      liquifyLastPtRef.current = pt;
      setIsDrawing(true);
      // Non-push modes (expand / pinch / twirl) respond immediately on tap/click too!
      if (liquifyMode !== 'push') {
        applyLiquifyStrokeSegment(session, pt, pt, Math.max(10, liquifySize / 2), liquifyStrength / 100, liquifyMode);
        scheduleLivePaint();
      }
      return;
    }

    // Selection tools: Lasso, Polygonal Lasso, Lasso Fill, Polygonal Lasso Fill, Rect Select, Ellipse Select
    // Shift = Add to existing selection; Alt = Subtract from existing selection!
    if (
      activeTool === 'lasso' ||
      activeTool === 'polylasso' ||
      activeTool === 'lassofill' ||
      activeTool === 'polylassofill' ||
      activeTool === 'rectselect' ||
      activeTool === 'ellipseselect'
    ) {
      const isFillTool = activeTool === 'lassofill' || activeTool === 'polylassofill';
      const opMode: 'replace' | 'add' | 'subtract' = isFillTool
        ? 'replace'
        : e.shiftKey
          ? 'add'
          : e.altKey
            ? 'subtract'
            : 'replace';

      // Only drag existing selection when NOT holding Shift (Add) or Alt (Subtract) and NOT mid-poly!
      const inSelectedRegion =
        opMode === 'replace' &&
        lassoClosed &&
        selectionPolys.length > 0 &&
        lassoPoints.length === 0 &&
        isPointInSelection(pt, selectionPolys, lassoInverted);
      if (inSelectedRegion) {
        const activeLayer = layers.find((l) => l.id === activeLayerId);
        // Recompute hit strokes fresh so Invert Selection (Ctrl+Shift+I) and layer/frame switches always move the right strokes!
        let freshHits = selectedStrokeIds;
        if (activeLayer && activeLayer.type === 'drawing') {
          const effStrokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
          freshHits = effStrokes
            .filter((st) => {
              if (st.tool === 'image') {
                const ix = st.imageX ?? 0;
                const iy = st.imageY ?? 0;
                const iw = st.imageW ?? canvasWidth;
                const ih = st.imageH ?? canvasHeight;
                return (
                  isPointInSelection({ x: ix + iw / 2, y: iy + ih / 2 }, selectionPolys, lassoInverted) ||
                  isPointInSelection({ x: ix, y: iy }, selectionPolys, lassoInverted) ||
                  isPointInSelection({ x: ix + iw, y: iy + ih }, selectionPolys, lassoInverted)
                );
              }
              if (st.tool === 'text' && st.points[0]) {
                const fs = st.fontSize || 48;
                const lines = (st.text || '').split(/\r?\n/);
                const maxChars = Math.max(1, ...lines.map((l) => l.length));
                return isPointInSelection(
                  { x: st.points[0].x + (maxChars * fs * 0.6) / 2, y: st.points[0].y + (lines.length * fs * 1.2) / 2 },
                  selectionPolys,
                  lassoInverted
                );
              }
              return st.points.some((p) => isPointInSelection(p, selectionPolys, lassoInverted));
            })
            .map((st) => st.id);
          setSelectedStrokeIds(freshHits);
        }
        if (
          activeLayer &&
          !activeLayer.adjustment &&
          !activeLayer.locked &&
          activeLayer.type !== 'folder' &&
          freshHits.length > 0
        ) {
          pushUndoSnapshot();
        }
        setIsDraggingSelection(true);
        setDragLastPt(pt);
        return;
      }

      if (activeTool === 'rectselect' || activeTool === 'ellipseselect') {
        selectionOpModeRef.current = opMode;
        if (opMode === 'replace') {
          setSelectionPolys([]);
          setLassoClosed(false);
          setLassoInverted(false);
          setSelectedStrokeIds([]);
        }
        setSelectShapeStart(pt);
        setLassoPoints([pt]);
        setIsDrawing(true);
        return;
      }

      // Polygonal mode: dedicated polylasso or polylassofill
      const isPolyMode = activeTool === 'polylasso' || activeTool === 'polylassofill';
      if (isPolyMode) {
        if (lassoPoints.length === 0) {
          selectionOpModeRef.current = opMode;
          if (opMode === 'replace' && lassoClosed) {
            setSelectionPolys([]);
            setLassoClosed(false);
            setLassoInverted(false);
            setSelectedStrokeIds([]);
          }
          setLassoPoints([pt]);
          setLassoCursor(pt);
          return;
        }
        // Close if clicking near first point (within 14 screen px)
        if (lassoPoints.length >= 3) {
          const first = lassoPoints[0];
          const dist = Math.hypot(pt.x - first.x, pt.y - first.y) * zoom;
          if (dist < 14) {
            if (activeTool === 'polylassofill') {
              commitPolyFill(lassoPoints);
            } else {
              closeLassoAndSelect(lassoPoints, false, selectionOpModeRef.current);
              selectionOpModeRef.current = 'replace';
            }
            return;
          }
        }
        setLassoPoints((prev) => [...prev, pt]);
        setLassoCursor(pt);
        return;
      }

      // Freehand Lasso / LassoFill start
      selectionOpModeRef.current = opMode;
      if (opMode === 'replace') {
        setSelectionPolys([]);
        setLassoClosed(false);
        setLassoInverted(false);
        setSelectedStrokeIds([]);
      }
      freeLasso.current = [pt];
      setLassoPoints([pt]);
      setIsDrawing(true);
      return;
    }

    return startPaint(e, pt);
  };
}
