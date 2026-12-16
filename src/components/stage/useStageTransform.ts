import type { useStageSelection } from './useStageSelection';
import type { useStageScene } from './useStageScene';
import { useLayerSelectionTarget } from '../useLayerSelection';
import { nearestQuadHandle, sameQuad, validQuad } from '../canvas/perspectiveTransform';
import { visitStamp } from '../../utils/stampGeometry';
import {
  cloneQuad,
  isPointInPolygon,
  mapStrokesToQuadPure,
  type Quad,
  type TransformHandle
} from '../canvas/transformHelpers';
import { useEffect, useState, useCallback } from 'react';
import { Point, Stroke } from '../../types/harmony';
import { renderStroke, getEffectiveFrameStrokes } from '../../utils/canvasRenderer';
import { getSelectionBounds, traceSelectionPath } from '../../utils/selectionUtils';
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

    // If a Lasso / Rect / Ellipse / Magic Wand selection is active -> cut exact pixels inside (supports multi-contour, holes & inverted!)
    if (lassoClosed && selectionPolys.length > 0) {
      const bounds = getSelectionBounds(selectionPolys, lassoInverted, canvasWidth, canvasHeight);
      if (!bounds) return;
      const { minX, minY, maxX, maxY } = bounds;
      if (maxX <= 0 || maxY <= 0 || minX >= canvasWidth || minY >= canvasHeight) return;
      const bx = Math.max(0, Math.floor(minX));
      const by = Math.max(0, Math.floor(minY));
      const ex = Math.min(canvasWidth, Math.ceil(maxX));
      const ey = Math.min(canvasHeight, Math.ceil(maxY));
      const bw = ex - bx;
      const bh = ey - by;
      if (bw < 2 || bh < 2) return;

      const full = document.createElement('canvas');
      full.width = canvasWidth;
      full.height = canvasHeight;
      const fctx = full.getContext('2d');
      if (!fctx) return;
      for (const st of frameStrokes) renderStroke(fctx, st);

      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = bw;
      cropCanvas.height = bh;
      const cctx = cropCanvas.getContext('2d');
      if (!cctx) return;
      traceSelectionPath(cctx, selectionPolys, lassoInverted, canvasWidth, canvasHeight, bx, by);
      cctx.clip('evenodd');
      cctx.drawImage(full, bx, by, bw, bh, 0, 0, bw, bh);

      const floatingStroke: Stroke = {
        id: `st-tf-sel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        tool: 'image',
        artLayer: activeArtLayer,
        swatchId: activeSwatch.id,
        color: '#ffffff',
        size: 1,
        opacity: 1,
        smoothing: 0,
        points: [{ x: bx, y: by }],
        imageDataUrl: cropCanvas.toDataURL('image/png'),
        imageX: bx,
        imageY: by,
        imageW: bw,
        imageH: bh,
        imageQuad: {
          tl: { x: bx, y: by },
          tr: { x: bx + bw, y: by },
          br: { x: bx + bw, y: by + bh },
          bl: { x: bx, y: by + bh }
        }
      };
      const eraseMask: Stroke = {
        id: `st-tf-cut-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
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
        inverted: lassoInverted || undefined
      };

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
      setTransformOrigBounds({ minX: bx, minY: by, maxX: bx + bw, maxY: by + bh });
      setTransformQuad({
        tl: { x: bx, y: by },
        tr: { x: bx + bw, y: by },
        br: { x: bx + bw, y: by + bh },
        bl: { x: bx, y: by + bh }
      });
      setTransformQuadHistory([]);
      setTransformQuadRedo([]);
      setTransformSubMode('scale');
      setTransformMenuPos(null);
      setTransformActive(true);
      return;
    }

    // No selection active -> transform all strokes on the current frame!
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const st of frameStrokes) {
      if (st.tool === 'image') {
        if (st.imageQuad) {
          for (const p of [st.imageQuad.tl, st.imageQuad.tr, st.imageQuad.br, st.imageQuad.bl]) {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
          }
        } else {
          const ix = st.imageX ?? 0;
          const iy = st.imageY ?? 0;
          const iw = st.imageW ?? canvasWidth;
          const ih = st.imageH ?? canvasHeight;
          if (ix < minX) minX = ix;
          if (iy < minY) minY = iy;
          if (ix + iw > maxX) maxX = ix + iw;
          if (iy + ih > maxY) maxY = iy + ih;
        }
      } else if (st.tool === 'text' && st.points.length >= 1) {
        const tx = st.points[0].x;
        const ty = st.points[0].y;
        const fs = st.fontSize || 48;
        const lines = (st.text || '').split(/\r?\n/);
        const maxChars = Math.max(1, ...lines.map((l) => l.length));
        const tw = Math.max(fs, maxChars * fs * 0.62);
        const th = Math.max(fs, lines.length * fs * 1.2);
        if (tx < minX) minX = tx;
        if (ty < minY) minY = ty;
        if (tx + tw > maxX) maxX = tx + tw;
        if (ty + th > maxY) maxY = ty + th;
      } else if (st.pressureMapping?.stamp?.frames.length) {
        visitStamp(st, st.pressureMapping.stamp, (_img, _pt, x, y, w, h, angle) => {
          const c = Math.abs(Math.cos(angle)),
            s = Math.abs(Math.sin(angle));
          const rx = (w * c + h * s) / 2,
            ry = (w * s + h * c) / 2;
          minX = Math.min(minX, x - rx);
          maxX = Math.max(maxX, x + rx);
          minY = Math.min(minY, y - ry);
          maxY = Math.max(maxY, y + ry);
        });
      } else {
        for (const p of st.points) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
      }
    }
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) return;
    if (maxX - minX < 10) {
      minX -= 5;
      maxX += 5;
    }
    if (maxY - minY < 10) {
      minY -= 5;
      maxY += 5;
    }

    transformSavedLassoRef.current = null;
    setTransformCutEraseMask(null);
    setTransformOrigStrokes(
      typeof structuredClone === 'function' ? structuredClone(frameStrokes) : JSON.parse(JSON.stringify(frameStrokes))
    );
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
