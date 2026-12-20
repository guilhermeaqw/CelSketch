import { isWarmup } from '../isWarmup';
import { pushHistory } from '../historyBudget';
import type { HarmonySet, HarmonyState } from '../types';
import { cloneStrokesWithNewIds, makeSnapshot, resolveEffectiveStrokes, splitCelDurationsAt } from '../storeHelpers';
import { canEditStrokes } from './strokeSlice';

export const createCelExposureSlice = (set: HarmonySet) => ({
  setCelDuration: (layerId, startFrame, duration) =>
    set((s) => {
      if (isWarmup(s)) return s;
      const target = s.layers.find((l) => l.id === layerId);
      if (!target || target.adjustment || target.locked || target.type === 'folder') return s;
      return {
        layers: s.layers.map((l) => {
          if (l.id !== layerId) return l;
          const nextExisting = Object.keys(l.frames)
            .map(Number)
            .filter((f) => f > startFrame)
            .sort((a, b) => a - b)[0];
          const maxDur = nextExisting
            ? Math.max(1, nextExisting - startFrame)
            : Math.max(1, s.totalFrames - startFrame + 1);
          const clamped = Math.max(1, Math.min(maxDur, Math.round(duration)));
          return {
            ...l,
            celDurations: {
              ...(l.celDurations || {}),
              [startFrame]: clamped
            }
          };
        }),
        isDirty: true
      };
    }),
  moveCelFrame: (layerId, fromFrame, toFrame) =>
    set((s) => {
      if (isWarmup(s)) return s;
      if (fromFrame === toFrame || toFrame < 1 || toFrame > s.totalFrames) return s;
      const target = s.layers.find((l) => l.id === layerId);
      if (!target || target.adjustment || target.locked || target.type === 'folder' || target.frames[fromFrame] === undefined) return s;
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== layerId) return l;
        const srcStrokes = l.frames[fromFrame];
        if (srcStrokes === undefined) return l;
        const nextFrames = { ...l.frames };
        delete nextFrames[fromFrame];
        nextFrames[toFrame] = srcStrokes;

        let nextDur = { ...(l.celDurations || {}) };
        const movedDur = nextDur[fromFrame];
        delete nextDur[fromFrame];
        delete nextDur[toFrame];
        nextDur = splitCelDurationsAt(nextDur, toFrame, false);
        if (movedDur) {
          const nextAfter = Object.keys(nextFrames)
            .map(Number)
            .filter((f) => f > toFrame)
            .sort((a, b) => a - b)[0];
          const maxDur = nextAfter
            ? Math.max(1, nextAfter - toFrame)
            : Math.max(1, s.totalFrames - toFrame + 1);
          nextDur[toFrame] = Math.min(movedDur, maxDur);
        }
        const nextTags = { ...(l.frameTags || {}) };
        const movedTag = nextTags[fromFrame];
        delete nextTags[fromFrame];
        delete nextTags[toFrame];
        if (movedTag) nextTags[toFrame] = movedTag;

        const nextKfs = { ...(l.keyframes || {}) };
        const movedKf = nextKfs[fromFrame];
        delete nextKfs[fromFrame];
        delete nextKfs[toFrame];
        if (movedKf) nextKfs[toFrame] = movedKf;

        return { ...l, frames: nextFrames, celDurations: nextDur, frameTags: nextTags, keyframes: nextKfs };
      });
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        currentFrame: toFrame,
        isDirty: true
      };
    }),
  splitExposure: (layerId, frame) =>
    set((s) => {
      if (isWarmup(s)) return s;
      const layer = s.layers.find(l => l.id === layerId);
      if (!canEditStrokes(layer) || layer.type !== 'drawing' || layer.frames[frame] !== undefined ||
          !Number.isInteger(frame) || frame < 1 || frame > s.totalFrames) return s;
      const strokes = resolveEffectiveStrokes(layer, frame);
      if (!strokes.length) return s;
      const updated = {
        ...layer,
        frames: { ...layer.frames, [frame]: cloneStrokesWithNewIds(strokes, 'st-split') },
        celDurations: splitCelDurationsAt(layer.celDurations, frame, true)
      };
      return {
        layers: s.layers.map(l => l.id === layerId ? updated : l),
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        isDirty: true
      };
    }),
  substituteCel: (layerId, targetFrame, sourceFrame) =>
    set((s) => {
      if (isWarmup(s)) return s;
      const target = s.layers.find((l) => l.id === layerId);
      if (!target || target.adjustment || target.locked || target.type === 'folder' || !target.frames[sourceFrame]) return s;
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== layerId) return l;
        const src = l.frames[sourceFrame];
        if (!src) return l;
        return {
          ...l,
          frames: {
            ...l.frames,
            [targetFrame]: cloneStrokesWithNewIds(src, 'st-sub')
          },
          celDurations: splitCelDurationsAt(l.celDurations, targetFrame, true)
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
