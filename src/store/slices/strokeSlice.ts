import { materializeHeld as copyHeld, appendCel } from '../heldCel';
import { effectTarget } from '../effectMask';
import { eraseTargets } from '../eraseTargets';
import { pushHistory } from '../historyBudget';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import type { HarmonySet, HarmonyState } from '../types';
import { fillBehind } from './fillBehind';
import {
  makeSnapshot,
  resolveEffectiveStrokes,
  splitCelDurationsAt
} from '../storeHelpers';

export function canEditStrokes(layer: DrawingLayer | undefined): layer is DrawingLayer {
  return !!layer && !layer.adjustment && !layer.locked && layer.type !== 'folder' && layer.type !== 'camera';
}

// Stroke edits preserve order and IDs. Only reuse positions on that exact immutable array.
const strokeTargets = new WeakMap<DrawingLayer[], { id: string; indices: number[] }>();

function editStrokeLayers(s: HarmonyState, tool:string, mode: 'erase' | 'draw' | 'other', edit: (layer: DrawingLayer, suffix: string) => DrawingLayer | null) {
  const { layers, activeLayerId: id } = s;
  const cached = strokeTargets.get(layers);
  const indices = cached?.id === id ? cached.indices : [];
  if (!indices.length) {
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].id === id) indices.push(i);
    }
  }
  if (mode !== 'other' && (layers[indices[0]]?.type === 'folder' || (s.selectedLayerIds?.length > 1 && s.selectedLayerIds.includes(id)))) {
    if (mode !== 'erase') return null;
    const targets = eraseTargets(s);
    if (!targets?.size) return null;
    const next = layers.slice();
    for (let i = 0; i < layers.length; i++) {
      if (!targets.has(layers[i].id)) continue;
      const edited = edit(layers[i], targets.size === 1 ? '' : '-layer-' + i);
      if (!edited) return null;
      next[i] = edited;
    }
    return next;
  }
  if(mode!=='other' && layers[indices[0]]?.adjustment){
    const target=effectTarget(s,tool);
    if(!target)return null;
    const next=target.layers.slice();
    const index=next.findIndex(l=>l.id===target.activeLayerId);
    const edited=edit(next[index],'');
    if(!edited)return null;
    next[index]=edited;
    return next;
  }
  // Legacy duplicate IDs: the first match gates editing, all matches receive the edit.
  if (!indices.length || !canEditStrokes(layers[indices[0]])) return null;
  const next = layers.slice();
  for (const i of indices) {
    const edited = edit(layers[i], '');
    if (!edited) return null;
    next[i] = edited;
  }
  strokeTargets.set(next, { id, indices });
  return next;
}

function gestureMode(stroke: Stroke) {
  if (stroke.tool === 'eraser') return 'erase';
  if (stroke.tool === 'image' || stroke.tool === 'erase_poly') return 'other';
  return 'draw';
}

export const createStrokeSlice = (set: HarmonySet) => ({
  addStroke: (stroke, insertAtBottom = false) => {
    let applied = false;
    set((s) => {
      let finalStroke: Stroke | undefined;
      const layers = editStrokeLayers(s, stroke.tool, insertAtBottom ? 'other' : gestureMode(stroke), (l, suffix) => {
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
          insertAtBottom ||
          l.holdFrames ||
          l.alphaLock
        ) {
          // A stretched cel can be visible even when holdFrames is off.
          existing = copyHeld(resolveEffectiveStrokes(l, s.currentFrame));
        } else {
          existing = [];
        }
        const nextFrameStrokes = insertAtBottom
          ? fillBehind(existing, finalStroke, s.canvasWidth, s.canvasHeight, s.infiniteCanvas)
          : appendCel(existing, [suffix ? { ...finalStroke, id: stroke.id + suffix } : finalStroke]);
        if (!nextFrameStrokes) return null;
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
      applied = true;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        layers,
        isDirty: true
      };
    });
    return applied;
  },

  addStrokesBatch: (newStrokes, materializeHeld = true, bypassAlphaLock = false) =>
    set((s) => {
      if (newStrokes.length === 0) return s;
      const layers = editStrokeLayers(s, newStrokes[0].tool, newStrokes.every(st => st.tool === 'eraser') ? 'erase' :
        newStrokes.some(st => gestureMode(st) === 'draw') ? 'draw' : 'other', (l, suffix) => {
        const isDirectUndefined = l.frames[s.currentFrame] === undefined;
        let base: Stroke[] = !isDirectUndefined ? l.frames[s.currentFrame] : [];
        if (isDirectUndefined && (materializeHeld || l.holdFrames || l.alphaLock)) {
          const eff = resolveEffectiveStrokes(l, s.currentFrame);
          if (eff.length > 0) base = copyHeld(eff);
        }
        const taggedNew = newStrokes.map((st) =>
          suffix ? { ...st, id: st.id + suffix } : !bypassAlphaLock && l.alphaLock && st.tool !== 'eraser' && st.tool !== 'erase_poly'
            ? { ...st, alphaLock: true }
            : st
        );
        return {
          ...l,
          frames: {
            ...l.frames,
            [s.currentFrame]: appendCel(base, taggedNew)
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
