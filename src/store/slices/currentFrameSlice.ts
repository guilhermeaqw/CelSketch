import { isWarmup } from '../isWarmup';
import { pushHistory } from '../historyBudget';
import type { HarmonySet, HarmonyState } from '../types';
import {
  cloneStrokesWithNewIds,
  makeSnapshot,
  resolveEffectiveStrokes,
  shiftRecordKeys,
  splitCelDurationsAt
} from '../storeHelpers';
import { canEditStrokes } from './strokeSlice';

export const createCurrentFrameSlice = (set: HarmonySet) => ({
  insertFrameAfterCurrent: () =>
    set((s) => {
      if (isWarmup(s)) return s;
      const activeLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(activeLayer)) return s;
      const snapshot = makeSnapshot(s);

      // If current frame has no frame yet on this layer, create it right here AND auto-split any stretched Cel covering it!
      if (activeLayer.frames[s.currentFrame] === undefined) {
        const layers = s.layers.map((l) =>
          l.id === s.activeLayerId
            ? {
                ...l,
                frames: { ...l.frames, [s.currentFrame]: [] },
                celDurations: splitCelDurationsAt(l.celDurations, s.currentFrame, true)
              }
            : l
        );
        return {
          undoStack: pushHistory(s.undoStack, snapshot),
          redoStack: [],
          layers,
          isDirty: true
        };
      }

      const insertAt = s.currentFrame + 1;
      let maxShiftedFrame = insertAt;
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const shifted = shiftRecordKeys(l.frames, insertAt, 1);
        shifted[insertAt] = [];
        const shiftedDur = splitCelDurationsAt(shiftRecordKeys(l.celDurations, insertAt, 1), insertAt, false);
        const shiftedTags = shiftRecordKeys(l.frameTags, insertAt, 1);
        const shiftedKfs = shiftRecordKeys(l.keyframes, insertAt, 1);
        for (const k of Object.keys(shifted)) {
          const f = Number(k);
          maxShiftedFrame = Math.max(maxShiftedFrame, f + Math.max(1, shiftedDur[f] || 1) - 1);
        }
        return {
          ...l,
          frames: shifted,
          celDurations: shiftedDur,
          frameTags: shiftedTags,
          keyframes: shiftedKfs
        };
      });
      const newTotal = Math.min(1000, Math.max(s.totalFrames, maxShiftedFrame));
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        totalFrames: newTotal,
        playEnd: Math.min(newTotal, Math.max(s.playEnd, insertAt)),
        currentFrame: Math.min(newTotal, insertAt),
        isDirty: true
      };
    }),

  clearCurrentFrame: () =>
    set((s) => {
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        return {
          ...l,
          frames: {
            ...l.frames,
            [s.currentFrame]: []
          },
          celDurations:
            l.frames[s.currentFrame] === undefined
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

  duplicateFrameToNext: () =>
    set((s) => {
      if (isWarmup(s)) return s;
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const next = Math.min(1000, s.currentFrame + 1);
      if (next === s.currentFrame) return s;
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const curr = resolveEffectiveStrokes(l, s.currentFrame);
        return {
          ...l,
          frames: {
            ...l.frames,
            [next]: cloneStrokesWithNewIds(curr, 'st-dup')
          },
          celDurations: splitCelDurationsAt(l.celDurations, next, true)
        };
      });
      const newTotal = Math.max(s.totalFrames, next);
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        totalFrames: newTotal,
        playEnd: Math.max(s.playEnd, next),
        currentFrame: next,
        isDirty: true
      };
    }),
} satisfies Partial<HarmonyState>);
