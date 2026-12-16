import type { useStageScene } from './useStageScene';
import { useRef, useEffect, useState, useCallback } from 'react';
import { Point, Stroke } from '../../types/harmony';
import { getEffectiveFrameStrokes } from '../../utils/canvasRenderer';
import { combineSelections, getSelectionBounds, isPointInSelection } from '../../utils/selectionUtils';
type Inputs = { scene: ReturnType<typeof useStageScene> };

export function useStageSelection({ scene }: Inputs) {
  const {
    setActiveSelectionPoly,
    invertSelectionTrigger,
    canvasWidth,
    canvasHeight,
    layers,
    activeLayerId,
    currentFrame,
    activeArtLayer,
    activeSwatch,
    activeColor,
    brushOpacity,
    addStroke,
    pushRecentColor,
    captureTimelapseStep
  } = scene;

  const transformSavedLassoRef = useRef<Point[][] | null>(null);
  const transformSavedLassoInvertedRef = useRef<boolean>(false);
  const selectionOpModeRef = useRef<'replace' | 'add' | 'subtract'>('replace');

  const [selectionPolys, setSelectionPolys] = useState<Point[][]>([]);
  const freeLasso = useRef<Point[] | null>(null);
  const [lassoPoints, setLassoPoints] = useState<Point[]>([]);
  const [lassoClosed, setLassoClosed] = useState(false);
  const [lassoInverted, setLassoInverted] = useState(false);
  const [lassoCursor, setLassoCursor] = useState<Point | null>(null);
  const [selectShapeStart, setSelectShapeStart] = useState<Point | null>(null);
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);

  const [isDraggingSelection, setIsDraggingSelection] = useState(false);
  const [dragLastPt, setDragLastPt] = useState<Point | null>(null);

  useEffect(() => {
    const hasClosed = lassoClosed && selectionPolys.length > 0;
    setActiveSelectionPoly(
      hasClosed ? selectionPolys[0] : null,
      hasClosed ? lassoInverted : false,
      hasClosed ? selectionPolys : null
    );
  }, [lassoClosed, selectionPolys, lassoInverted, setActiveSelectionPoly]);

  // Respond to Invert Selection button / Ctrl+Shift+I shortcut
  useEffect(() => {
    if (invertSelectionTrigger === 0) return;
    if (lassoClosed && selectionPolys.length > 0) {
      setLassoInverted((v) => !v);
    }
  }, [invertSelectionTrigger]);

  const closeLassoAndSelect = useCallback(
    (poly: Point[], inverted = false, opMode: 'replace' | 'add' | 'subtract' = 'replace') => {
      if (poly.length < 3) {
        if (opMode === 'replace') {
          setSelectionPolys([]);
          setLassoPoints([]);
          setLassoClosed(false);
          setLassoInverted(false);
          setSelectedStrokeIds([]);
        } else {
          // Aborted tiny drag while adding/subtracting -> keep existing selection intact!
          setLassoPoints([]);
          setLassoCursor(null);
        }
        return;
      }

      const combined = combineSelections(
        lassoClosed ? selectionPolys : [],
        lassoInverted,
        poly,
        inverted,
        opMode,
        canvasWidth,
        canvasHeight
      );

      if (combined.polys.length === 0) {
        setSelectionPolys([]);
        setLassoPoints([]);
        setLassoClosed(false);
        setLassoInverted(false);
        setLassoCursor(null);
        setSelectedStrokeIds([]);
        return;
      }

      const activeLayer = layers.find((l) => l.id === activeLayerId);
      const strokes = activeLayer ? getEffectiveFrameStrokes(activeLayer, currentFrame) : [];
      const bounds = getSelectionBounds(combined.polys, combined.inverted, canvasWidth, canvasHeight);
      const pMinX = bounds ? bounds.minX : 0;
      const pMinY = bounds ? bounds.minY : 0;
      const pMaxX = bounds ? bounds.maxX : canvasWidth;
      const pMaxY = bounds ? bounds.maxY : canvasHeight;

      const hits = strokes
        .filter((st) => {
          if (st.tool === 'image') {
            const ix = st.imageX ?? 0;
            const iy = st.imageY ?? 0;
            const iw = st.imageW ?? canvasWidth;
            const ih = st.imageH ?? canvasHeight;
            const samples: Point[] = st.imageQuad
              ? [
                  st.imageQuad.tl,
                  st.imageQuad.tr,
                  st.imageQuad.br,
                  st.imageQuad.bl,
                  {
                    x: (st.imageQuad.tl.x + st.imageQuad.tr.x + st.imageQuad.br.x + st.imageQuad.bl.x) / 4,
                    y: (st.imageQuad.tl.y + st.imageQuad.tr.y + st.imageQuad.br.y + st.imageQuad.bl.y) / 4
                  }
                ]
              : [
                  { x: ix, y: iy },
                  { x: ix + iw, y: iy },
                  { x: ix + iw, y: iy + ih },
                  { x: ix, y: iy + ih },
                  { x: ix + iw / 2, y: iy + ih / 2 }
                ];
            if (samples.some((p) => isPointInSelection(p, combined.polys, combined.inverted))) return true;
            return !combined.inverted && pMaxX >= ix && pMinX <= ix + iw && pMaxY >= iy && pMinY <= iy + ih;
          }
          if (st.tool === 'text' && st.points.length >= 1) {
            const tx = st.points[0].x;
            const ty = st.points[0].y;
            const fs = st.fontSize || 48;
            const lines = (st.text || '').split(/\r?\n/);
            const maxChars = Math.max(1, ...lines.map((l) => l.length));
            const tw = maxChars * fs * 0.6;
            const th = lines.length * fs * 1.2;
            return isPointInSelection({ x: tx + tw / 2, y: ty + th / 2 }, combined.polys, combined.inverted);
          }
          if (
            (st.tool === 'rectangle' ||
              st.tool === 'ellipse' ||
              st.tool === 'line' ||
              st.tool === 'polygon' ||
              st.tool === 'star' ||
              st.tool === 'arrow') &&
            st.points.length >= 2
          ) {
            const a = st.points[0];
            const b = st.points[st.points.length - 1];
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            return (
              isPointInSelection(a, combined.polys, combined.inverted) ||
              isPointInSelection(b, combined.polys, combined.inverted) ||
              isPointInSelection(mid, combined.polys, combined.inverted)
            );
          }
          return st.points.some((p) => isPointInSelection(p, combined.polys, combined.inverted));
        })
        .map((st) => st.id);

      setSelectionPolys(combined.polys);
      setLassoPoints([]);
      setLassoClosed(true);
      setLassoInverted(combined.inverted);
      setLassoCursor(null);
      setSelectedStrokeIds(hits);
    },
    [lassoClosed, selectionPolys, lassoInverted, layers, activeLayerId, currentFrame, canvasWidth, canvasHeight]
  );

  const commitPolyFill = useCallback(
    (poly: Point[]) => {
      if (poly.length < 3) {
        setLassoPoints([]);
        setLassoClosed(false);
        setLassoCursor(null);
        setSelectedStrokeIds([]);
        return;
      }
      const newStroke: Stroke = {
        id: `st-polyfill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: 'fill',
        artLayer: activeArtLayer,
        swatchId: activeSwatch.id,
        color: activeColor,
        size: 1,
        opacity: brushOpacity,
        smoothing: 0,
        points: poly.map((p) => ({ x: p.x, y: p.y })),
        filled: true
      };
      addStroke(newStroke);
      pushRecentColor(activeColor);
      captureTimelapseStep();
      setLassoPoints([]);
      setLassoClosed(false);
      setLassoCursor(null);
      setSelectedStrokeIds([]);
    },
    [activeArtLayer, activeSwatch.id, activeColor, brushOpacity, addStroke, pushRecentColor, captureTimelapseStep]
  );

  const fillSelection = useCallback(() => {
    if (!lassoClosed || selectionPolys.length === 0) return;
    const newStroke: Stroke = {
      id: `st-fill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tool: 'fill',
      artLayer: activeArtLayer,
      swatchId: activeSwatch.id,
      color: activeColor,
      size: 1,
      opacity: brushOpacity,
      smoothing: 0,
      points: selectionPolys[0].map((p) => ({ x: p.x, y: p.y })),
      extraPolys:
        selectionPolys.length > 1
          ? selectionPolys.slice(1).map((poly) => poly.map((p) => ({ x: p.x, y: p.y })))
          : undefined,
      filled: true,
      inverted: lassoInverted
    };
    addStroke(newStroke);
  }, [
    lassoClosed,
    selectionPolys,
    lassoInverted,
    activeArtLayer,
    activeSwatch.id,
    activeColor,
    brushOpacity,
    addStroke
  ]);

  const deleteSelection = useCallback(() => {
    if (!lassoClosed || selectionPolys.length === 0) return;
    // Exact polygon erase mask: erases pixels inside selection (supports multi-contour, holes & inverted!)
    const eraseMask: Stroke = {
      id: `st-erase-poly-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tool: 'erase_poly',
      artLayer: activeArtLayer,
      swatchId: activeSwatch.id,
      color: '#000000',
      size: 1,
      opacity: 1,
      smoothing: 0,
      points: selectionPolys[0].map((p) => ({ x: p.x, y: p.y })),
      extraPolys:
        selectionPolys.length > 1
          ? selectionPolys.slice(1).map((poly) => poly.map((p) => ({ x: p.x, y: p.y })))
          : undefined,
      filled: true,
      inverted: lassoInverted
    };
    addStroke(eraseMask);
    setSelectedStrokeIds([]);
  }, [lassoClosed, selectionPolys, lassoInverted, activeArtLayer, activeSwatch.id, addStroke]);

  return {
    setSelectionPolys,
    setLassoPoints,
    setLassoCursor,
    setLassoClosed,
    setLassoInverted,
    setSelectedStrokeIds,
    freeLasso,
    setSelectShapeStart,
    lassoClosed,
    selectionPolys,
    lassoInverted,
    transformSavedLassoRef,
    transformSavedLassoInvertedRef,
    deleteSelection,
    closeLassoAndSelect,
    fillSelection,
    lassoPoints,
    commitPolyFill,
    selectionOpModeRef,
    lassoCursor,
    selectedStrokeIds,
    setIsDraggingSelection,
    setDragLastPt,
    isDraggingSelection,
    dragLastPt,
    selectShapeStart
  };
}
