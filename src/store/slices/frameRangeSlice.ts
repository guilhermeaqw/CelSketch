import { isWarmup } from '../isWarmup';
import { pushHistory } from '../historyBudget';
import type { LayerTransformKeyframe, PoseTag, Stroke } from '../../types/harmony';
import type { HarmonySet, HarmonyState } from '../types';
import { makeSnapshot, normalizeCelDurations, splitCelDurationsAt } from '../storeHelpers';

export const createFrameRangeSlice = (set: HarmonySet) => ({
  reverseFrameRange: (layerId, startFrame, endFrame) =>
    set((s) => {
      if (isWarmup(s)) return s;
      const a = Math.min(startFrame, endFrame);
      const b = Math.max(startFrame, endFrame);
      if (a === b) return s;
      const target = s.layers.find((l) => l.id === layerId);
      if (!target || target.adjustment || target.locked || target.type === 'folder') return s;
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== layerId) return l;
        const nextFrames = { ...l.frames };
        const nextDur = { ...(l.celDurations || {}) };
        const nextTags = { ...(l.frameTags || {}) };
        const nextKfs = { ...(l.keyframes || {}) };

        // Trim any earlier stretched cel that spills into [a, b]
        for (const [k, d] of Object.entries(nextDur)) {
          const cf = Number(k);
          if (cf < a && cf + d - 1 >= a) {
            nextDur[cf] = Math.max(1, a - cf);
          }
        }

        // Collect all cels starting in [a, b] with their effective duration clamped to [a, b]
        const cels: Array<{
          start: number;
          dur: number;
          strokes?: Stroke[];
          tag?: PoseTag;
          kf?: LayerTransformKeyframe;
        }> = [];
        for (let f = a; f <= b; f++) {
          const hasAny =
            l.frames[f] !== undefined || nextTags[f] !== undefined || nextKfs[f] !== undefined;
          if (hasAny) {
            const rawDur = Math.max(1, nextDur[f] || 1);
            const clampedDur = Math.min(rawDur, b - f + 1);
            cels.push({
              start: f,
              dur: clampedDur,
              strokes: l.frames[f],
              tag: nextTags[f],
              kf: nextKfs[f]
            });
          }
          delete nextFrames[f];
          delete nextDur[f];
          delete nextTags[f];
          delete nextKfs[f];
        }

        // Mirror each cel block [start .. start+dur-1] cleanly inside [a, b] so nothing spills out!
        for (const cel of cels) {
          const celEnd = cel.start + cel.dur - 1;
          const newStart = a + (b - celEnd);
          if (cel.strokes !== undefined) nextFrames[newStart] = cel.strokes;
          if (cel.dur > 1) nextDur[newStart] = cel.dur;
          if (cel.tag !== undefined) nextTags[newStart] = cel.tag;
          if (cel.kf !== undefined) nextKfs[newStart] = cel.kf;
        }
        return { ...l, frames: nextFrames, celDurations: nextDur, frameTags: nextTags, keyframes: nextKfs };
      });
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        isDirty: true
      };
    }),
  deleteFrameRange: (layerId, startFrame, endFrame) =>
    set((s) => {
      if (isWarmup(s)) return s;
      const a = Math.min(startFrame, endFrame);
      const b = Math.max(startFrame, endFrame);
      const target = s.layers.find((l) => l.id === layerId);
      if (!target || target.adjustment || target.locked || target.type === 'folder') return s;
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== layerId) return l;
        const nextFrames = { ...l.frames };
        const nextDur = { ...(l.celDurations || {}) };
        const nextTags = { ...(l.frameTags || {}) };
        const nextKfs = { ...(l.keyframes || {}) };
        const nextCamKfs = l.cameraKeyframes ? { ...l.cameraKeyframes } : undefined;
        for (let f = a; f <= b; f++) {
          delete nextFrames[f];
          delete nextDur[f];
          delete nextTags[f];
          delete nextKfs[f];
          if (nextCamKfs) delete nextCamKfs[f];
        }
        // Trim any earlier stretched Cel whose tail overlaps [a, b]
        for (const [k, rawDur] of Object.entries(nextDur)) {
          const start = Number(k);
          const dur = Math.max(1, rawDur || 1);
          if (start < a && start + dur - 1 >= a) {
            nextDur[start] = Math.max(1, a - start);
          }
        }
        return {
          ...l,
          frames: nextFrames,
          celDurations: normalizeCelDurations(nextFrames, nextDur),
          frameTags: nextTags,
          keyframes: nextKfs,
          ...(nextCamKfs ? { cameraKeyframes: nextCamKfs } : {})
        };
      });
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        isDirty: true
      };
    }),
  moveFrameRange: (layerId, startFrame, endFrame, delta) =>
    set((s) => {
      if (isWarmup(s)) return s;
      if (delta === 0) return s;
      const a = Math.min(startFrame, endFrame);
      const b = Math.max(startFrame, endFrame);
      if (a + delta < 1 || b + delta > s.totalFrames) return s;
      const target = s.layers.find((l) => l.id === layerId);
      if (!target || target.adjustment || target.locked || target.type === 'folder') return s;
      const snapshot = makeSnapshot(s);
      const layers = s.layers.map((l) => {
        if (l.id !== layerId) return l;
        const nextFrames = { ...l.frames };
        let nextDur = { ...(l.celDurations || {}) };
        const nextTags = { ...(l.frameTags || {}) };
        const nextKfs = { ...(l.keyframes || {}) };
        const tmpF: Record<number, Stroke[]> = {};
        const tmpD: Record<number, number> = {};
        const tmpT: Record<number, PoseTag> = {};
        const tmpK: Record<number, LayerTransformKeyframe> = {};
        for (let f = a; f <= b; f++) {
          if (l.frames[f] !== undefined) {
            tmpF[f + delta] = l.frames[f];
            delete nextFrames[f];
          }
          if (nextDur[f] !== undefined) {
            tmpD[f + delta] = nextDur[f];
            delete nextDur[f];
          }
          if (nextTags[f] !== undefined) {
            tmpT[f + delta] = nextTags[f];
            delete nextTags[f];
          }
          if (nextKfs[f] !== undefined) {
            tmpK[f + delta] = nextKfs[f];
            delete nextKfs[f];
          }
        }
        // Clear destination range completely (including orphaned frames) before writing moved frames
        for (let f = a; f <= b; f++) {
          const dest = f + delta;
          delete nextFrames[dest];
          delete nextDur[dest];
          delete nextTags[dest];
          delete nextKfs[dest];
        }
        for (const [k, v] of Object.entries(tmpF)) {
          const nf = Number(k);
          nextFrames[nf] = v;
          nextDur = splitCelDurationsAt(nextDur, nf, false);
        }
        for (const [k, v] of Object.entries(tmpD)) {
          const nf = Number(k);
          nextDur[nf] = Math.max(1, Math.min(v, s.totalFrames - nf + 1));
        }
        for (const [k, v] of Object.entries(tmpT)) nextTags[Number(k)] = v;
        for (const [k, v] of Object.entries(tmpK)) nextKfs[Number(k)] = v;
        return {
          ...l,
          frames: nextFrames,
          celDurations: normalizeCelDurations(nextFrames, nextDur),
          frameTags: nextTags,
          keyframes: nextKfs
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
