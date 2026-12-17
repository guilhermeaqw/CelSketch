import type { useStageSelection } from './useStageSelection';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageRulers } from './useStageRulers';
import type { useStageSampling } from './useStageSampling';
import type { useStageFeedback } from './useStageFeedback';
import { samplePointer, appendSamples } from '../canvas/pointerInput';
import { applyLiquifyStrokeSegment } from '../../utils/liquifyUtils';
import { steadyStrokePressure } from '../canvas/penPressure';
import type React from 'react';
import type { Point } from '../../types/harmony';
type Inputs = {
  selection: ReturnType<typeof useStageSelection>;
  scene: Pick<
    ReturnType<typeof useStageScene>,
    | 'moveStrokes'
    | 'activeTool'
    | 'liquifySize'
    | 'liquifyStrength'
    | 'liquifyMode'
    | 'brushSmoothing'
    | 'usePressure'
    | 'zoom'
  >;
  gesture: ReturnType<typeof useStrokeSession>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'scheduleLivePaint'>;
  ruler: Pick<ReturnType<typeof useStageRulers>, 'screenToCanvas' | 'connecting' | 'ellipseRuler'>;
  input: Pick<ReturnType<typeof useStageSampling>, 'getPointFromEvent'>;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'penHudTimerRef' | 'penHudSpanRef'>;
};

export function createPaintDrag({ selection, scene, gesture, surfaces, ruler, input, feedback }: Inputs) {
  const {
    isDraggingSelection,
    dragLastPt,
    selectedStrokeIds,
    setSelectionPolys,
    setDragLastPt,
    lassoPoints,
    setLassoCursor,
    selectShapeStart,
    setLassoPoints,
    freeLasso
  } = selection;
  const { moveStrokes, activeTool, liquifySize, liquifyStrength, liquifyMode, brushSmoothing, usePressure, zoom } =
    scene;
  const {
    isDrawing,
    liquifySessionRef,
    liquifyLastPtRef,
    encloseActiveRef,
    enclosePointsRef,
    draftStrokeRef,
    timedStart,
    stabilizerCursorRef,
    stabilizerTipRef,
    shiftLineOriginRef,
    shiftLineAxisRef
  } = gesture;
  const { scheduleLivePaint } = surfaces;
  const { screenToCanvas, connecting, ellipseRuler } = ruler;
  const { getPointFromEvent } = input;
  const { penHudTimerRef, penHudSpanRef } = feedback;
  return (e: React.PointerEvent<HTMLCanvasElement>, pt: Point) => {
    // Dragging selected lasso strokes
    if (isDraggingSelection && dragLastPt) {
      const dx = pt.x - dragLastPt.x;
      const dy = pt.y - dragLastPt.y;
      if (selectedStrokeIds.length > 0) {
        moveStrokes(selectedStrokeIds, dx, dy);
      }
      setSelectionPolys((prev) => prev.map((poly) => poly.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }))));
      setDragLastPt(pt);
      return;
    }

    // Polygonal lasso rubber-band cursor preview
    if ((activeTool === 'polylasso' || activeTool === 'polylassofill') && lassoPoints.length > 0) {
      setLassoCursor(pt);
      return;
    }

    // Rectangle / Ellipse selection drag
    if ((activeTool === 'rectselect' || activeTool === 'ellipseselect') && isDrawing && selectShapeStart) {
      const x1 = selectShapeStart.x;
      const y1 = selectShapeStart.y;
      const x2 = pt.x;
      const y2 = pt.y;
      if (activeTool === 'rectselect') {
        setLassoPoints([
          { x: x1, y: y1 },
          { x: x2, y: y1 },
          { x: x2, y: y2 },
          { x: x1, y: y2 }
        ]);
      } else {
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        const rx = Math.abs(x2 - x1) / 2;
        const ry = Math.abs(y2 - y1) / 2;
        const ellipsePts: Point[] = [];
        for (let i = 0; i < 36; i++) {
          const ang = (i / 36) * Math.PI * 2;
          ellipsePts.push({ x: cx + Math.cos(ang) * rx, y: cy + Math.sin(ang) * ry });
        }
        setLassoPoints(ellipsePts);
      }
      return;
    }

    // Live Liquify pixel warp on pointer move — ZERO React setState per move!
    if (activeTool === 'liquify' && isDrawing && liquifySessionRef.current && liquifyLastPtRef.current) {
      const prevPt = liquifyLastPtRef.current;
      liquifyLastPtRef.current = pt;
      const radius = Math.max(10, liquifySize / 2);
      const strength = liquifyStrength / 100;
      applyLiquifyStrokeSegment(liquifySessionRef.current, prevPt, pt, radius, strength, liquifyMode);
      scheduleLivePaint();
      return;
    }

    // Smart Enclose & Fill loose loop / Smart Brush tracing (ZERO React re-renders per move!)
    if (activeTool === 'enclosefill' && encloseActiveRef.current && enclosePointsRef.current.length > 0) {
      const pts = enclosePointsRef.current;
      const last = pts[pts.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
        pts.push(pt);
        scheduleLivePaint();
      }
      return;
    }

    // Freehand lasso / Lasso Fill drawing (supports Shift=Add & Alt=Subtract even while an existing selection is closed!)
    if ((activeTool === 'lasso' || activeTool === 'lassofill') && isDrawing) {
      // Accumulate tablet samples without cloning the polygon or rendering React per event.
      const polygon = freeLasso.current;
      if (polygon) {
        const samples = e.nativeEvent.getCoalescedEvents?.();
        if (samples?.length) {
          for (const sample of samples) polygon.push(screenToCanvas(sample.clientX, sample.clientY));
        } else polygon.push(pt);
        scheduleLivePaint();
      }
      return;
    }

    const prev = draftStrokeRef.current;
    if (!isDrawing || !prev) return;

    // Use coalesced events for high-polling-rate drawing tablets (200Hz+) — ZERO React setState per pointermove!
    const nativeEv = e.nativeEvent as PointerEvent;
    const start = timedStart.current;
    const newPoints = samplePointer(
      nativeEv,
      start === null || prev.points[0]?.elapsedMs === undefined
        ? getPointFromEvent
        : (sample) => {
            const point = getPointFromEvent(sample);
            point.elapsedMs = Math.max(0, sample.timeStamp - start);
            return point;
          }
    );
    const lastPt = newPoints[newPoints.length - 1];
    if (connecting.current) {
      draftStrokeRef.current = { ...prev, points: [prev.points[0], lastPt] };
      scheduleLivePaint();
      return;
    }
    const now = performance.now();
    // Update Pen HUD directly via DOM ref — ZERO React re-renders while painting!
    if (now - penHudTimerRef.current > 120 && penHudSpanRef.current) {
      penHudTimerRef.current = now;
      const isPenType = e.pointerType === 'pen';
      penHudSpanRef.current.textContent = isPenType ? `Pen: ${Math.round((lastPt.pressure ?? 1) * 100)}%` : 'Mouse';
      penHudSpanRef.current.style.color = isPenType ? '#4ade80' : '#888';
    }
    // Shift can replace the draft with a straight line. Resume the ruler on the next stroke.
    if (e.shiftKey) ellipseRuler.append.current = null;
    if (ellipseRuler.append.current) {
      ellipseRuler.append.current(newPoints);
      stabilizerCursorRef.current = null;
      stabilizerTipRef.current = prev.points[prev.points.length - 1];
      scheduleLivePaint();
      return;
    }
    const previousCursor = stabilizerCursorRef.current;
    if (brushSmoothing > 0) {
      stabilizerCursorRef.current = lastPt;
    }

    if (
      prev.tool === 'line' ||
      prev.tool === 'rectangle' ||
      prev.tool === 'ellipse' ||
      prev.tool === 'polygon' ||
      prev.tool === 'star' ||
      prev.tool === 'arrow' ||
      prev.tool === 'gradient'
    ) {
      const p0 = prev.points[0];
      let endPt = lastPt;
      if (e.shiftKey) {
        const dx = lastPt.x - p0.x;
        const dy = lastPt.y - p0.y;
        if (prev.tool === 'line' || prev.tool === 'arrow' || prev.tool === 'gradient') {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const dist = Math.hypot(dx, dy);
          endPt = { ...lastPt, x: p0.x + Math.cos(ang) * dist, y: p0.y + Math.sin(ang) * dist };
        } else {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          endPt = { ...lastPt, x: p0.x + Math.sign(dx || 1) * side, y: p0.y + Math.sign(dy || 1) * side };
        }
      }
      draftStrokeRef.current = { ...prev, points: [p0, endPt] };
    } else if (prev.tool !== 'fill') {
      // Hold Shift while drawing -> lock perfectly faithful straight Horizontal or Vertical line!
      if (e.shiftKey && prev.points.length > 0) {
        const origin = shiftLineOriginRef.current || prev.points[0];
        const adx = Math.abs(lastPt.x - origin.x);
        const ady = Math.abs(lastPt.y - origin.y);
        if (!shiftLineAxisRef.current && Math.max(adx, ady) >= 3) {
          shiftLineAxisRef.current = adx >= ady ? 'h' : 'v';
        }
        const axis = shiftLineAxisRef.current || (adx >= ady ? 'h' : 'v');
        const endX = axis === 'h' ? lastPt.x : origin.x;
        const endY = axis === 'v' ? lastPt.y : origin.y;
        const steadyPressure = steadyStrokePressure(lastPt.pressure, usePressure);
        const segs = 24;
        const straightPts: Point[] = [];
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          straightPts.push({
            x: origin.x + (endX - origin.x) * t,
            y: origin.y + (endY - origin.y) * t,
            elapsedMs: lastPt.elapsedMs === undefined ? undefined : lastPt.elapsedMs * t,
            pressure: steadyPressure
          });
        }
        draftStrokeRef.current = { ...prev, smoothing: 0, points: straightPts };
      } else {
        const previousCount = prev.points.length;
        const leavingShift = !!shiftLineAxisRef.current;
        if (leavingShift) {
          shiftLineAxisRef.current = null;
          prev.smoothing = brushSmoothing;
        }
        stabilizerTipRef.current = appendSamples(
          prev.points,
          newPoints,
          brushSmoothing,
          stabilizerTipRef.current,
          prev.preset !== 'sai_binary' && ['brush', 'pencil', 'eraser'].includes(prev.tool) ? zoom : 0
        );
        // Always advance the filter. The guide joins the last emitted point
        // to the raw cursor, even when the filtered tip is below threshold.
        const guideMoved = brushSmoothing > 0 &&
          (previousCursor?.x !== lastPt.x || previousCursor?.y !== lastPt.y);
        if (prev.points.length === previousCount && !guideMoved && !leavingShift) return;
      }
    }
    scheduleLivePaint();
  };
}
