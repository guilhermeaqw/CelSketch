import type { useStageSelection } from './useStageSelection';
import type { useStageScene } from './useStageScene';
import { useLayerSelectionTarget } from '../useLayerSelection';
import { nearestQuadHandle, sameQuad, validQuad } from '../canvas/perspectiveTransform';
import { cutTransformSelection, frameTransformBounds } from './transformSource';
import {
  cloneQuad,
  isPointInPolygon,
  mapStrokesToQuadPure,
  type Quad,
  type TransformHandle
} from '../canvas/transformHelpers';
import { useEffect, useState, useCallback } from 'react';
import { Point, Stroke } from '../../types/harmony';
import { getEffectiveFrameStrokes } from '../../utils/canvasRenderer';
type Inputs = { selection: ReturnType<typeof useStageSelection>; scene: ReturnType<typeof useStageScene> };

export function useStageTransform({ selection, scene }: Inputs) {
  const {
    setSelectionPolys,
    setLassoPoints,
    setLassoCursor,
    setLassoClosed,
    setLassoInverted,
    setSelectedStrokeIds,
    lassoClosed,
    selectionPolys,
    lassoInverted,
    transformSavedLassoRef,
    transformSavedLassoInvertedRef
  } = selection;
  const {
    canvasWidth,
    canvasHeight,
    layers,
    activeLayerId,
    currentFrame,
    cropMode,
    setCropMode,
    activeArtLayer,
    activeSwatch,
    addStrokesBatch,
    replaceStrokes,
    captureTimelapseStep,
    zoom
  } = scene;

  const [transformActive, setTransformActive] = useState(false);
  useLayerSelectionTarget(
    { setSelectionPolys, setLassoPoints, setLassoCursor, setLassoClosed, setLassoInverted, setSelectedStrokeIds },
    transformActive
  );
  const [transformSubMode, setTransformSubMode] = useState<'scale' | 'perspective'>('scale');
  const [transformOrigStrokes, setTransformOrigStrokes] = useState<Stroke[]>([]);
  const [transformCutEraseMask, setTransformCutEraseMask] = useState<Stroke | null>(null);
  const [transformOrigBounds, setTransformOrigBounds] = useState<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  } | null>(null);
  const [transformQuad, setTransformQuad] = useState<Quad | null>(null);
  const [transformQuadHistory, setTransformQuadHistory] = useState<Quad[]>([]);
  const [transformQuadRedo, setTransformQuadRedo] = useState<Quad[]>([]);
  const [activeTransformHandle, setActiveTransformHandle] = useState<TransformHandle | null>(null);
  const [hoverTransformHandle, setHoverTransformHandle] = useState<TransformHandle | null>(null);
  const [transformDragStart, setTransformDragStart] = useState<{ pt: Point; quad: Quad } | null>(null);
  const [transformMenuPos, setTransformMenuPos] = useState<{ x: number; y: number } | null>(null);

  const mapStrokesToQuad = useCallback(
    (origStrokes: Stroke[], bounds: { minX: number; minY: number; maxX: number; maxY: number }, quad: Quad): Stroke[] =>
      mapStrokesToQuadPure(origStrokes, bounds, quad, canvasWidth, canvasHeight),
    [canvasWidth, canvasHeight]
  );

  const openTransform = useCallback(() => {
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (!activeLayer || activeLayer.adjustment || activeLayer.locked || activeLayer.type === 'folder') return;
    const frameStrokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
    if (frameStrokes.length === 0) return;

    // Never allow Crop Mode and Free Transform to overlap
    if (cropMode) setCropMode(false);

    let bounds;
    if (lassoClosed && selectionPolys.length > 0) {
      const cut = cutTransformSelection(
        frameStrokes, selectionPolys, lassoInverted, canvasWidth, canvasHeight, activeArtLayer, activeSwatch
      );
      if (!cut) return;
      const { floatingStroke, eraseMask, bx, by, bw, bh } = cut;
      // Save selection polygons + inverted flag so Esc restores them cleanly!
      transformSavedLassoRef.current = selectionPolys.map((poly) => poly.map((p) => ({ ...p })));
      transformSavedLassoInvertedRef.current = lassoInverted;
      setSelectionPolys([]);
      setLassoPoints([]);
      setLassoClosed(false);
      setLassoInverted(false);
      setLassoCursor(null);
      setSelectedStrokeIds([]);
      setTransformCutEraseMask(eraseMask);
      setTransformOrigStrokes([floatingStroke]);
      bounds = { minX: bx, minY: by, maxX: bx + bw, maxY: by + bh };
    } else {
      bounds = frameTransformBounds(frameStrokes, canvasWidth, canvasHeight);
      if (!bounds) return;
      transformSavedLassoRef.current = null;
      setTransformCutEraseMask(null);
      setTransformOrigStrokes(
        typeof structuredClone === 'function' ? structuredClone(frameStrokes) : JSON.parse(JSON.stringify(frameStrokes))
      );
    }
    const { minX, minY, maxX, maxY } = bounds;
    setTransformOrigBounds({ minX, minY, maxX, maxY });
    setTransformQuad({
      tl: { x: minX, y: minY },
      tr: { x: maxX, y: minY },
      br: { x: maxX, y: maxY },
      bl: { x: minX, y: maxY }
    });
    setTransformQuadHistory([]);
    setTransformQuadRedo([]);
    setTransformSubMode('scale');
    setTransformMenuPos(null);
    setTransformActive(true);
  }, [
    layers,
    activeLayerId,
    currentFrame,
    cropMode,
    setCropMode,
    lassoClosed,
    selectionPolys,
    lassoInverted,
    activeArtLayer,
    activeSwatch.id,
    canvasWidth,
    canvasHeight
  ]);

  const cancelTransform = useCallback(() => {
    if (transformSavedLassoRef.current && transformSavedLassoRef.current.length > 0) {
      setSelectionPolys(transformSavedLassoRef.current);
      setLassoPoints([]);
      setLassoClosed(true);
      setLassoInverted(transformSavedLassoInvertedRef.current);
    }
    transformSavedLassoRef.current = null;
    transformSavedLassoInvertedRef.current = false;
    setTransformActive(false);
    setTransformQuad(null);
    setTransformQuadHistory([]);
    setTransformQuadRedo([]);
    setTransformOrigBounds(null);
    setTransformOrigStrokes([]);
    setTransformCutEraseMask(null);
    setTransformMenuPos(null);
    setActiveTransformHandle(null);
    setTransformDragStart(null);
  }, []);

  const commitTransform = useCallback(() => {
    if (!transformActive || !transformOrigBounds || !transformQuad) return;
    const { minX, minY, maxX, maxY } = transformOrigBounds;
    if (
      !validQuad(transformQuad) ||
      sameQuad(transformQuad, {
        tl: { x: minX, y: minY },
        tr: { x: maxX, y: minY },
        br: { x: maxX, y: maxY },
        bl: { x: minX, y: maxY }
      })
    ) {
      cancelTransform();
      return;
    }
    const mapped = mapStrokesToQuad(transformOrigStrokes, transformOrigBounds, transformQuad);
    if (transformCutEraseMask) {
      addStrokesBatch([transformCutEraseMask, ...mapped], true, true);
    } else {
      replaceStrokes(mapped);
    }
    transformSavedLassoRef.current = null;
    transformSavedLassoInvertedRef.current = false;
    setTransformActive(false);
    setTransformQuad(null);
    setTransformQuadHistory([]);
    setTransformQuadRedo([]);
    setTransformOrigBounds(null);
    setTransformOrigStrokes([]);
    setTransformCutEraseMask(null);
    setTransformMenuPos(null);
    setActiveTransformHandle(null);
    setTransformDragStart(null);
    captureTimelapseStep();
  }, [
    cancelTransform,
    transformActive,
    transformOrigBounds,
    transformQuad,
    transformOrigStrokes,
    transformCutEraseMask,
    mapStrokesToQuad,
    addStrokesBatch,
    replaceStrokes,
    captureTimelapseStep
  ]);

  // Automatically cancel transform if user switches layer or frame
  useEffect(() => {
    if (transformActive) cancelTransform();
  }, [activeLayerId, currentFrame]);

  const undoTransformStep = useCallback(() => {
    if (!transformActive || !transformQuad) return;
    if (transformQuadHistory.length === 0) return;
    const prevQuad = transformQuadHistory[transformQuadHistory.length - 1];
    setTransformQuadHistory((h) => h.slice(0, -1));
    setTransformQuadRedo((r) => [...r, cloneQuad(transformQuad)]);
    setTransformQuad(prevQuad);
  }, [transformActive, transformQuad, transformQuadHistory]);

  const redoTransformStep = useCallback(() => {
    if (!transformActive || !transformQuad || transformQuadRedo.length === 0) return;
    const nextQuad = transformQuadRedo[transformQuadRedo.length - 1];
    setTransformQuadRedo((r) => r.slice(0, -1));
    setTransformQuadHistory((h) => [...h, cloneQuad(transformQuad)]);
    setTransformQuad(nextQuad);
  }, [transformActive, transformQuad, transformQuadRedo]);

  const flipQuadH = useCallback(() => {
    if (!transformQuad) return;
    setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(transformQuad)]);
    setTransformQuadRedo([]);
    setTransformQuad({ tl: transformQuad.tr, tr: transformQuad.tl, br: transformQuad.bl, bl: transformQuad.br });
  }, [transformQuad]);

  const flipQuadV = useCallback(() => {
    if (!transformQuad) return;
    setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(transformQuad)]);
    setTransformQuadRedo([]);
    setTransformQuad({ tl: transformQuad.bl, tr: transformQuad.br, br: transformQuad.tr, bl: transformQuad.tl });
  }, [transformQuad]);

  const rotateQuadBy = useCallback(
    (deg: number) => {
      if (!transformQuad) return;
      setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(transformQuad)]);
      setTransformQuadRedo([]);
      const q = transformQuad;
      const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
      const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const r = (p: Point): Point => ({
        x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
        y: cy + (p.x - cx) * sin + (p.y - cy) * cos
      });
      setTransformQuad({ tl: r(q.tl), tr: r(q.tr), br: r(q.br), bl: r(q.bl) });
    },
    [transformQuad]
  );

  const hitTestTransformHandle = useCallback(
    (pt: Point, q: Quad): TransformHandle | null =>
      nearestQuadHandle(pt, q, zoom) ?? (isPointInPolygon(pt, [q.tl, q.tr, q.br, q.bl]) ? 'move' : 'rot'),
    [zoom]
  );

  return {
    transformActive,
    setTransformActive,
    setTransformQuad,
    setActiveTransformHandle,
    setTransformDragStart,
    setHoverTransformHandle,
    commitTransform,
    openTransform,
    transformDragStart,
    redoTransformStep,
    undoTransformStep,
    cancelTransform,
    transformQuad,
    setTransformQuadHistory,
    setTransformQuadRedo,
    activeTransformHandle,
    transformCutEraseMask,
    transformOrigBounds,
    mapStrokesToQuad,
    transformOrigStrokes,
    transformSubMode,
    setTransformMenuPos,
    hitTestTransformHandle,
    hoverTransformHandle,
    transformMenuPos,
    setTransformSubMode,
    flipQuadH,
    flipQuadV,
    rotateQuadBy
  };
}
