import { eraseSelectedDrawings, localMask } from './eraseSelectedDrawings';
import { selectionTest } from '../../utils/selectionTest';
import { commitLassoFill } from './fillSymmetry';
import type { useStageScene } from './useStageScene';
import { useRef, useEffect, useState, useCallback } from 'react';
import { type Point, type Stroke } from '../../types/harmony';
import { getEffectiveFrameStrokes } from '../../utils/canvasRenderer';
import { combineSelections, selectionIntersectsImage } from '../../utils/selectionUtils';
type Inputs = { scene: ReturnType<typeof useStageScene> };

export function useStageSelection({ scene }: Inputs) {
  const {
    setActiveSelectionPoly,
    invertSelectionTrigger,
    activeTool, symmetryMode, symmetrySettings,
    canvasWidth,
    canvasHeight,
    layers,
    activeLayerId,
    eraseIds,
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
  const [selectionHidden,setSelectionHidden]=useState(false);
  // A replacement selection must be visible, even if the previous one was hidden.
  useEffect(()=>setSelectionHidden(false),[selectionPolys,lassoClosed,lassoInverted]);
  const [lassoCursor, setLassoCursor] = useState<Point | null>(null);
  const [selectShapeStart, setSelectShapeStart] = useState<Point | null>(null);
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);

  const [isDraggingSelection, setIsDraggingSelection] = useState(false);
  const [dragLastPt, setDragLastPt] = useState<Point | null>(null);

  const [editingVertex,setEditingVertex] = useState(false);
  const revision = useRef(scene.selectionRevision);
  const transforming = useRef<Point[][] | null>(null);
  const drafting = lassoPoints.length > 0;
  useEffect(() => {
    if (revision.current !== scene.selectionRevision) {
      revision.current = scene.selectionRevision;
      const restored = scene.readSelection();
      const polys = restored.activeSelectionPolys ?? [];
      freeLasso.current = null;
      setSelectionPolys(polys);
      setLassoClosed(polys.length > 0);
      setLassoInverted(restored.activeSelectionInverted);
      setLassoPoints([]);
      setLassoCursor(null);
      setSelectedStrokeIds([]);
      return;
    }
    if (drafting || editingVertex) return;
    const temporary = !!transformSavedLassoRef.current;
    const record = !temporary && transforming.current !== selectionPolys && !isDraggingSelection;
    transforming.current = transformSavedLassoRef.current;
    const hasClosed = lassoClosed && selectionPolys.length > 0;
    setActiveSelectionPoly(
      hasClosed ? selectionPolys[0] : null,
      hasClosed ? lassoInverted : false,
      hasClosed ? selectionPolys : null, record
    );
  }, [lassoClosed, selectionPolys, lassoInverted, setActiveSelectionPoly,
    drafting, editingVertex, isDraggingSelection, scene.selectionRevision]);

  // Respond to Invert Selection button / Ctrl+Shift+I shortcut
  useEffect(() => {
    if (invertSelectionTrigger === 0) return;
    if (lassoClosed && selectionPolys.length > 0) {
      setLassoInverted((v) => !v);
    }
  }, [invertSelectionTrigger]);

  const closeLassoAndSelect = useCallback(
    (poly: Point[], inverted = false, opMode: 'replace' | 'add' | 'subtract' = 'replace', parts?: Point[][]) => {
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
        canvasHeight,
        { activeTool, symmetryMode, symmetrySettings }, parts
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
      const contains = selectionTest(combined.polys, combined.inverted);
      const hits = strokes
        .filter((st) => {
          if (st.tool === 'image') {
            const ix = st.imageX ?? 0;
            const iy = st.imageY ?? 0;
            const iw = st.imageW ?? canvasWidth;
            const ih = st.imageH ?? canvasHeight;
            const q = st.imageQuad;
            return selectionIntersectsImage(combined, q
              ? [q.tl, q.tr, q.br, q.bl]
              : [
                  { x: ix, y: iy },
                  { x: ix + iw, y: iy },
                  { x: ix + iw, y: iy + ih },
                  { x: ix, y: iy + ih }
                ]);
          }
          if (st.tool === 'text' && st.points.length >= 1) {
            const tx = st.points[0].x;
            const ty = st.points[0].y;
            const fs = st.fontSize || 48;
            const lines = (st.text || '').split(/\r?\n/);
            const maxChars = Math.max(1, ...lines.map((l) => l.length));
            const tw = maxChars * fs * 0.6;
            const th = lines.length * fs * 1.2;
            return contains({ x: tx + tw / 2, y: ty + th / 2 });
          }
          if (
            (st.tool === 'rectangle' ||
              (st.tool === 'ellipse' && !st.ellipseQuad) ||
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
              contains(a) ||
              contains(b) ||
              contains(mid)
            );
          }
          return st.points.some((p) => contains(p));
        })
        .map((st) => st.id);

      setSelectionPolys(combined.polys);
      setLassoPoints([]);
      setLassoClosed(true);
      setLassoInverted(combined.inverted);
      setLassoCursor(null);
      setSelectedStrokeIds(hits);
    },
    [lassoClosed, selectionPolys, lassoInverted, layers, activeLayerId, currentFrame,
      canvasWidth, canvasHeight, activeTool, symmetryMode, symmetrySettings]
  );

  const commitPolyFill = useCallback(
    (poly: Point[]) => {
      commitLassoFill(scene, poly, lassoClosed ? selectionPolys : undefined, lassoInverted);
      setLassoPoints([]);
      setLassoCursor(null);
    },
    [scene, lassoClosed, selectionPolys, lassoInverted]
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

  const eraseSelection = useCallback((activeOnly: boolean) => {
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
    if (!activeOnly && eraseIds !== undefined) eraseSelectedDrawings(eraseMask);
    else {
      const layer = layers.find(l => l.id === activeLayerId);
      if (!layer) return;
      const local = localMask(eraseMask, layer, currentFrame, canvasWidth, canvasHeight);
      if (!local) return;
      addStroke(local);
    }
    setSelectedStrokeIds([]);
  }, [lassoClosed, selectionPolys, lassoInverted, activeArtLayer, activeSwatch.id, addStroke, eraseIds,
    layers, activeLayerId, currentFrame, canvasWidth, canvasHeight]);

  const deleteSelection = useCallback(() => eraseSelection(false), [eraseSelection]);
  // Cut copies only the active drawing, even with multiple rows selected.
  const cutSelection = useCallback(() => eraseSelection(true), [eraseSelection]);

  return {
    selectionHidden, setSelectionHidden,
    setEditingVertex,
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
    deleteSelection, cutSelection,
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
