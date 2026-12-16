import { appendHistoryStrokes, pushHistory } from '../historyBudget';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import type { HarmonySet, HarmonyState } from '../types';
import { renderStroke } from '../../utils/canvasRenderer';
import {
  cloneStrokesWithNewIds,
  makeSnapshot,
  resolveEffectiveStrokes,
  splitCelDurationsAt
} from '../storeHelpers';

export function canEditStrokes(layer: DrawingLayer | undefined): layer is DrawingLayer {
  return !!layer && !layer.adjustment && !layer.locked && layer.type !== 'folder' && layer.type !== 'camera';
}

// Stroke edits preserve order and IDs. Only reuse positions on that exact immutable array.
const strokeTargets = new WeakMap<DrawingLayer[], { id: string; indices: number[] }>();

function editStrokeLayers(s: HarmonyState, edit: (layer: DrawingLayer) => DrawingLayer) {
  const { layers, activeLayerId: id } = s;
  const cached = strokeTargets.get(layers);
  const indices = cached?.id === id ? cached.indices : [];
  if (!indices.length) {
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].id === id) indices.push(i);
    }
  }
  // Legacy duplicate IDs: the first match gates editing, all matches receive the edit.
  if (!indices.length || !canEditStrokes(layers[indices[0]])) return null;
  const next = layers.slice();
  for (const i of indices) next[i] = edit(layers[i]);
  strokeTargets.set(next, { id, indices });
  return next;
}

export const createStrokeSlice = (set: HarmonySet) => ({
  addStroke: (stroke, insertAtBottom = false) =>
    set((s) => {
      let finalStroke: Stroke | undefined;
      const layers = editStrokeLayers(s, l => {
        finalStroke ??= l.alphaLock && stroke.tool !== 'eraser' && stroke.tool !== 'erase_poly' && !insertAtBottom
          ? { ...stroke, alphaLock: true }
          : stroke;
        const isDirectUndefined = l.frames[s.currentFrame] === undefined;
        let existing: Stroke[];
        if (!isDirectUndefined) {
          existing = l.frames[s.currentFrame];
        } else if (
          stroke.tool === 'eraser' ||
          stroke.tool === 'erase_poly' ||
          l.holdFrames ||
          l.alphaLock
        ) {
          // Materialize the currently displayed held/stretched drawing when erasing, alpha-locked, or on holdFrames layers
          existing = cloneStrokesWithNewIds(resolveEffectiveStrokes(l, s.currentFrame), 'st-mat');
        } else {
          existing = [];
        }
        let nextFrameStrokes: Stroke[];
        if (insertAtBottom && existing.some((st) => st.tool === 'eraser' || st.tool === 'erase_poly') && typeof document !== 'undefined') {
          // Bake existing erased layer cleanly so past eraser/delete strokes NEVER erase the new fill placed behind!
          const bakeCanvas = document.createElement('canvas');
          bakeCanvas.width = s.canvasWidth;
          bakeCanvas.height = s.canvasHeight;
          const bctx = bakeCanvas.getContext('2d', { willReadFrequently: true });
          if (bctx) {
            for (const st of existing) renderStroke(bctx, st);
            const imgData = bctx.getImageData(0, 0, s.canvasWidth, s.canvasHeight).data;
            let hasVisible = false;
            for (let p = 3; p < imgData.length; p += 4) {
              if (imgData[p] > 0) {
                hasVisible = true;
                break;
              }
            }
            if (hasVisible) {
              const bakedStroke: Stroke = {
                id: `st-baked-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                tool: 'image',
                artLayer: 'LA',
                swatchId: 'sw-black',
                color: '#ffffff',
                size: 1,
                opacity: 1,
                smoothing: 0,
                points: [{ x: 0, y: 0 }],
                imageDataUrl: bakeCanvas.toDataURL('image/png'),
                imageX: 0,
                imageY: 0,
                imageW: s.canvasWidth,
                imageH: s.canvasHeight
              };
              nextFrameStrokes = [finalStroke, bakedStroke];
            } else {
              nextFrameStrokes = [finalStroke];
            }
          } else {
            nextFrameStrokes = [finalStroke, ...existing];
          }
        } else {
          nextFrameStrokes = insertAtBottom ? [finalStroke, ...existing] : appendHistoryStrokes(existing, [finalStroke]);
        }
        return {
          ...l,
          frames: {
            ...l.frames,
            [s.currentFrame]: nextFrameStrokes
          },
          celDurations: isDirectUndefined
            ? splitCelDurationsAt(l.celDurations, s.currentFrame, true)
            : l.celDurations
        };
      });
      if (!layers) return s;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers,
        isDirty: true
      };
    }),

  addStrokesBatch: (newStrokes, materializeHeld = true, bypassAlphaLock = false) =>
    set((s) => {
      if (newStrokes.length === 0) return s;
      const layers = editStrokeLayers(s, l => {
        const isDirectUndefined = l.frames[s.currentFrame] === undefined;
        let base: Stroke[] = !isDirectUndefined ? l.frames[s.currentFrame] : [];
        if (isDirectUndefined && (materializeHeld || l.holdFrames || l.alphaLock)) {
          const eff = resolveEffectiveStrokes(l, s.currentFrame);
          if (eff.length > 0) base = cloneStrokesWithNewIds(eff, 'st-mat');
        }
        const taggedNew = newStrokes.map((st) =>
          !bypassAlphaLock && l.alphaLock && st.tool !== 'eraser' && st.tool !== 'erase_poly'
            ? { ...st, alphaLock: true }
            : st
        );
        return {
          ...l,
          frames: {
            ...l.frames,
            [s.currentFrame]: appendHistoryStrokes(base, taggedNew)
          },
          celDurations: isDirectUndefined
            ? splitCelDurationsAt(l.celDurations, s.currentFrame, true)
            : l.celDurations
        };
      });
      if (!layers) return s;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers,
        isDirty: true
      };
    }),

  moveStrokes: (strokeIds, dx, dy) =>
    set((s) => {
      if (strokeIds.length === 0 || (dx === 0 && dy === 0)) return s;
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const idSet = new Set(strokeIds);
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const isDirectUndefined = l.frames[s.currentFrame] === undefined;
        const existing = isDirectUndefined ? resolveEffectiveStrokes(l, s.currentFrame) : l.frames[s.currentFrame];
        return {
          ...l,
          frames: {
            ...l.frames,
            [s.currentFrame]: existing.map((st) => {
              if (!idSet.has(st.id)) return st;
              const next: Stroke = {
                ...st,
                points: st.points.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy })),
                ...(st.clipPolys
                  ? { clipPolys: st.clipPolys.map((poly) => poly.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy }))) }
                  : {}),
                ...(st.extraPolys
                  ? { extraPolys: st.extraPolys.map((poly) => poly.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy }))) }
                  : {})
              };
              if (st.tool === 'image') {
                next.imageX = (st.imageX ?? 0) + dx;
                next.imageY = (st.imageY ?? 0) + dy;
                if (st.imageQuad) {
                  next.imageQuad = {
                    tl: { x: st.imageQuad.tl.x + dx, y: st.imageQuad.tl.y + dy },
                    tr: { x: st.imageQuad.tr.x + dx, y: st.imageQuad.tr.y + dy },
                    br: { x: st.imageQuad.br.x + dx, y: st.imageQuad.br.y + dy },
                    bl: { x: st.imageQuad.bl.x + dx, y: st.imageQuad.bl.y + dy }
                  };
                }
              }
              return next;
            })
          },
          celDurations: isDirectUndefined
            ? splitCelDurationsAt(l.celDurations, s.currentFrame, true)
            : l.celDurations
        };
      });
      return { layers, isDirty: true };
    }),

  replaceStrokes: (updated) =>
    set((s) => {
      if (updated.length === 0) return s;
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const map = new Map(updated.map((st) => [st.id, st]));
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const isDirectUndefined = l.frames[s.currentFrame] === undefined;
        const existing = isDirectUndefined ? resolveEffectiveStrokes(l, s.currentFrame) : l.frames[s.currentFrame];
        const nextFrameStrokes =
          existing.length > 0 ? existing.map((st) => map.get(st.id) || st) : updated;
        return {
          ...l,
          frames: {
            ...l.frames,
            [s.currentFrame]: nextFrameStrokes
          },
          celDurations: isDirectUndefined
            ? splitCelDurationsAt(l.celDurations, s.currentFrame, true)
            : l.celDurations
        };
      });
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        isDirty: true
      };
    }),

  setFrameStrokes: (nextStrokes) =>
    set((s) => {
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const isDirectUndefined = l.frames[s.currentFrame] === undefined;
        return {
          ...l,
          frames: {
            ...l.frames,
            [s.currentFrame]: nextStrokes
          },
          celDurations: isDirectUndefined
            ? splitCelDurationsAt(l.celDurations, s.currentFrame, true)
            : l.celDurations
        };
      });
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        isDirty: true
      };
    }),

  deleteStrokes: (strokeIds) =>
    set((s) => {
      if (strokeIds.length === 0) return s;
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const idSet = new Set(strokeIds);
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const isDirectUndefined = l.frames[s.currentFrame] === undefined;
        const existing = isDirectUndefined ? resolveEffectiveStrokes(l, s.currentFrame) : l.frames[s.currentFrame];
        return {
          ...l,
          frames: {
            ...l.frames,
            [s.currentFrame]: existing.filter((st) => !idSet.has(st.id))
          },
          celDurations: isDirectUndefined
            ? splitCelDurationsAt(l.celDurations, s.currentFrame, true)
            : l.celDurations
        };
      });
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        isDirty: true
      };
    }),
} satisfies Partial<HarmonyState>);
