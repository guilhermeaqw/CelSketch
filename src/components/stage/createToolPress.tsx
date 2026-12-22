import { selectionTest } from '../../utils/selectionTest';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSelection } from './useStageSelection';
import type { usePaintGuard } from './usePaintGuard';
import type { useStageSurfaces } from './useStageSurfaces';
import type { createPaintPress } from './createPaintPress';
import { applyLiquifyStrokeSegment, createLiquifySession } from '../../utils/liquifyUtils';
import React from 'react';
import { type Point } from '../../types/harmony';
import { getEffectiveFrameStrokes } from '../../utils/canvasRenderer';
import { performMagicWandPolygon } from '../../utils/floodFill';
import { isPointInSelection } from '../../utils/selectionUtils';
import { beginCameraDrag } from './beginCameraDrag';
type Inputs = {
  wandRaster?: import('../../utils/floodFill').BucketRaster;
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

export function createToolPress({ scene, gesture, selection, blocking, surfaces, startPaint, wandRaster }: Inputs) {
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
      return beginCameraDrag(activeLayerObj, currentFrame, canvasWidth, canvasHeight, zoom, pt, cameraDragRef);
    }

    // Magic Wand (Varinha Mágica — W) with Shift=Add, Alt=Subtract, Reference, Tolerance, Close Gap, Expand & Exterior Detection!
    if (activeTool === 'magicwand') {
      const opMode: 'replace' | 'add' | 'subtract' = e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace';
      const started = performance.now();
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
        bucketCloseGap, wandRaster
      );
      const traced = performance.now();
      if (wandRes && wandRes.poly.length >= 3) {
        closeLassoAndSelect(wandRes.poly, wandRes.inverted, opMode, wandRes.polys);
      } else if (opMode === 'replace') {
        setSelectionPolys([]);
        setLassoPoints([]);
        setLassoClosed(false);
        setLassoInverted(false);
        setSelectedStrokeIds([]);
      }
      const finished = performance.now();
      if (finished - started >= 16 && typeof window !== 'undefined') {
        const log = window.harmonyAPI?.logEvent;
        log?.('wand:trace', traced - started);
        log?.('wand:select', finished - traced);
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
        !isFillTool &&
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
          const contains = selectionTest(selectionPolys, lassoInverted);
          freshHits = effStrokes
            .filter((st) => {
              if (st.tool === 'image') {
                const ix = st.imageX ?? 0;
                const iy = st.imageY ?? 0;
                const iw = st.imageW ?? canvasWidth;
                const ih = st.imageH ?? canvasHeight;
                return (
                  contains({ x: ix + iw / 2, y: iy + ih / 2 }) ||
                  contains({ x: ix, y: iy }) ||
                  contains({ x: ix + iw, y: iy + ih })
                );
              }
              if (st.tool === 'text' && st.points[0]) {
                const fs = st.fontSize || 48;
                const lines = (st.text || '').split(/\r?\n/);
                const maxChars = Math.max(1, ...lines.map((l) => l.length));
                return contains(
                  { x: st.points[0].x + (maxChars * fs * 0.6) / 2, y: st.points[0].y + (lines.length * fs * 1.2) / 2 }
                );
              }
              return st.points.some((p) => contains(p));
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
          if (!isFillTool && opMode === 'replace' && lassoClosed) {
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
      if (!isFillTool && opMode === 'replace') {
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
