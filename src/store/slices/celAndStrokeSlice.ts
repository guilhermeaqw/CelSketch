import { isWarmup } from '../isWarmup';
import { pushHistory } from '../historyBudget';
import { getInterpolatedLayerTransform } from '../../utils/layerResolver';
import { readSymmetry } from '../../utils/symmetry';
import type { LayerTransformKeyframe, PoseTag, Stroke } from '../../types/harmony';
import type { HarmonyGet, HarmonySet, HarmonyState } from '../types';
import {
  cloneStrokesWithNewIds,
  findCoveringCelStart,
  makeSnapshot,
  resolveEffectiveStrokes,
  shiftRecordKeys,
  splitCelDurationsAt
} from '../storeHelpers';
import { createFrameRangeSlice } from './frameRangeSlice';
import { canEditStrokes, createStrokeSlice } from './strokeSlice';
import { createCurrentFrameSlice } from './currentFrameSlice';
import { createCelExposureSlice } from './celExposureSlice';
export { canEditStrokes };
export const createCelAndStrokeSlice = (set: HarmonySet, _get: HarmonyGet) => ({
  ...createCelExposureSlice(set),
  setFrameTag: (layerId, frame, tag) =>
    set((s) => ({
      layers: s.layers.map((l) => {
        if (l.id !== layerId) return l;
        const next = { ...(l.frameTags || {}) };
        if (tag === null) delete next[frame];
        else next[frame] = tag;
        return { ...l, frameTags: next };
      }),
      isDirty: true
    })),
  setTimelineMarker: (frame, label) =>
    set((s) => {
      const next = { ...s.timelineMarkers };
      if (!label || !label.trim()) delete next[frame];
      else next[frame] = label.trim();
      return { timelineMarkers: next, isDirty: true };
    }),
  setTimelineCellWidth: (w) =>
    set({ timelineCellWidth: Math.max(12, Math.min(44, Math.round(w))) }),
  ...createFrameRangeSlice(set),
  toggleLayerHold: (id) =>
    set((s) => ({
      layers: s.layers.map((l) => (l.id === id ? { ...l, holdFrames: !l.holdFrames } : l)),
      isDirty: true
    })),
  toggleLayerAlphaLock: (id) =>
    set((s) => ({
      layers: s.layers.map((l) => (l.id === id ? { ...l, alphaLock: !l.alphaLock } : l)),
      isDirty: true
    })),
  toggleLayerClippingMask: (id) =>
    set((s) => ({
      undoStack:pushHistory(s.undoStack,makeSnapshot(s)),redoStack:[],
      layers: s.layers.map((l) => (l.id === id ? { ...l, clippingMask: !l.clippingMask } : l)),
      isDirty: true
    })),
  setLayerEffects: (id, effects) =>
    set((s) => ({
      undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
      redoStack: [],
      layers: s.layers.map((l) =>
        l.id === id
          ? {
              ...l,
              effects: {
                ...l.effects,
                curveMid: l.effects?.curveMid,
                curvePoints: l.effects?.curvePoints,
                blur: l.effects?.blur ?? 0,
                glow: l.effects?.glow ?? 0,
                glowColor: l.effects?.glowColor ?? '#38bdf8',
                dropShadow: l.effects?.dropShadow ?? false,
                ...effects
              }
            }
          : l
      ),
      isDirty: true
    })),
  setLayerKeyframe: (id, frame, kf) =>
    set((s) => ({
      layers: s.layers.map((l) => {
        if (l.id !== id) return l;
        const prev = l.keyframes?.[frame] || { x: 0, y: 0, scale: 1, rotation: 0, opacity: l.opacity };
        return {
          ...l,
          keyframes: {
            ...(l.keyframes || {}),
            [frame]: { ...prev, ...kf }
          }
        };
      }),
      isDirty: true
    })),
  deleteLayerKeyframe: (id, frame) =>
    set((s) => ({
      layers: s.layers.map((l) => {
        if (l.id !== id || !l.keyframes) return l;
        const copy = { ...l.keyframes };
        delete copy[frame];
        return { ...l, keyframes: copy };
      }),
      isDirty: true
    })),
  setSymmetrySettings: (patch) =>
    set(s=>({isDirty:true, symmetrySettings:readSymmetry({...s.symmetrySettings,...patch})})),
  toggleSymmetry: () =>
    set((s) => ({ isDirty: true, symmetryMode: s.symmetryMode === 'none' ? 'vertical' : 'none' })),
  setClipboardStrokes: (clipboardStrokes) => set({ clipboardStrokes }),
  copyCurrentFrame: () =>
    set((s) => {
      const layer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!layer || layer.type === 'folder') return s;
      const strokes = resolveEffectiveStrokes(layer, s.currentFrame);
      return { clipboardStrokes: cloneStrokesWithNewIds(strokes, 'st-clip') };
    }),
  pasteToCurrentFrame: () =>
    set((s) => {
      if (s.clipboardStrokes.length === 0) return s;
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const snapshot = makeSnapshot(s);
      const pasted = cloneStrokesWithNewIds(s.clipboardStrokes, 'st-paste');
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const existing = l.frames[s.currentFrame] || [];
        return {
          ...l,
          frames: { ...l.frames, [s.currentFrame]: [...existing, ...pasted] },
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
  extendExposureF5: () =>
    set((s) => {
      if (isWarmup(s)) return s;
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const snapshot = makeSnapshot(s);
      const coveringStart = findCoveringCelStart(targetLayer, s.currentFrame);
      const shiftFrom = coveringStart !== null
        ? coveringStart + Math.max(1, targetLayer.celDurations?.[coveringStart] || 1)
        : s.currentFrame + 1;
      let maxFrame = s.totalFrames;
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const nextFrames = shiftRecordKeys(l.frames, shiftFrom, 1);
        const nextDur = shiftRecordKeys(l.celDurations, shiftFrom, 1);
        const nextTags = shiftRecordKeys(l.frameTags, shiftFrom, 1);
        const nextKfs = shiftRecordKeys(l.keyframes, shiftFrom, 1);
        if (coveringStart !== null) {
          const prevDur = Math.max(1, l.celDurations?.[coveringStart] || 1);
          nextDur[coveringStart] = prevDur + 1;
          maxFrame = Math.max(maxFrame, coveringStart + prevDur);
        }
        for (const k of Object.keys(nextFrames)) {
          const f = Number(k);
          maxFrame = Math.max(maxFrame, f + Math.max(1, nextDur[f] || 1) - 1);
        }
        return { ...l, frames: nextFrames, celDurations: nextDur, frameTags: nextTags, keyframes: nextKfs };
      });
      const newTotal = Math.min(1000, Math.max(s.totalFrames, maxFrame));
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        totalFrames: newTotal,
        playEnd: Math.min(newTotal, Math.max(s.playEnd, Math.min(newTotal, maxFrame))),
        isDirty: true
      };
    }),
  reduceExposureShiftF5: () =>
    set((s) => {
      if (isWarmup(s)) return s;
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) return s;
      const removeAt = s.currentFrame;
      const snapshot = makeSnapshot(s);
      const coveringStart = findCoveringCelStart(targetLayer, removeAt);
      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        if (coveringStart !== null) {
          const prevDur = Math.max(1, l.celDurations?.[coveringStart] || 1);
          if (prevDur > 1) {
            const shiftFrom = coveringStart + prevDur;
            const nextFrames = shiftRecordKeys(l.frames, shiftFrom, -1);
            const nextDur = shiftRecordKeys(l.celDurations, shiftFrom, -1);
            const nextTags = shiftRecordKeys(l.frameTags, shiftFrom, -1);
            const nextKfs = shiftRecordKeys(l.keyframes, shiftFrom, -1);
            nextDur[coveringStart] = prevDur - 1;
            return { ...l, frames: nextFrames, celDurations: nextDur, frameTags: nextTags, keyframes: nextKfs };
          }
        }
        // Duration is 1 (or empty frame): remove removeAt and shift everything > removeAt left by 1
        const nextFrames: Record<number, Stroke[]> = {};
        for (const [k, v] of Object.entries(l.frames)) {
          const f = Number(k);
          if (f < removeAt) nextFrames[f] = v;
          else if (f > removeAt) nextFrames[f - 1] = v;
        }
        const nextDur: Record<number, number> = {};
        for (const [k, v] of Object.entries(l.celDurations || {})) {
          const f = Number(k);
          if (f < removeAt) nextDur[f] = v;
          else if (f > removeAt) nextDur[f - 1] = v;
        }
        const nextTags: Record<number, PoseTag> = {};
        for (const [k, v] of Object.entries(l.frameTags || {})) {
          const f = Number(k);
          if (f < removeAt) nextTags[f] = v;
          else if (f > removeAt) nextTags[f - 1] = v;
        }
        const nextKfs: Record<number, LayerTransformKeyframe> = {};
        for (const [k, v] of Object.entries(l.keyframes || {})) {
          const f = Number(k);
          if (f < removeAt) nextKfs[f] = v;
          else if (f > removeAt) nextKfs[f - 1] = v;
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
  setAudioTrack: (audioTrack) =>
    set((s) => {
      const prevUrl = s.audioTrack?.objectUrl;
      if (prevUrl && prevUrl !== audioTrack?.objectUrl) {
        const usedByOtherTab = s.openScenes.some(
          (sc) => sc.id !== s.activeSceneId && sc.audioTrack?.objectUrl === prevUrl
        );
        if (!usedByOtherTab) {
          try {
            URL.revokeObjectURL(prevUrl);
          } catch {
            // ignore
          }
        }
      }
      return { audioTrack, isDirty: true };
    }),
  renameLayer: (id, name) =>
    set((s) => ({
      layers: s.layers.map((l) => (l.id === id ? { ...l, name } : l)),
      isDirty: true
    })),
  setLayerOpacity: (id, opacity) =>
    set((s) => ({
      layers: s.layers.map((l) => (l.id === id ? { ...l, opacity } : l)),
      isDirty: true
    })),
  setSelectedLayersOpacity: (opacity, gesture) =>
    set((s) => {
      const targetSet = new Set(s.selectedLayerIds.length > 0 ? s.selectedLayerIds : [s.activeLayerId]);
      const frame = s.currentFrame;
      const layers = s.layers.map(layer => {
        if (!targetSet.has(layer.id) || layer.locked) return layer;
        if (!layer.keyframes || !Object.keys(layer.keyframes).length) {
          return layer.opacity === opacity ? layer : { ...layer, opacity };
        }
        const current = getInterpolatedLayerTransform(layer, frame);
        if (current.opacity === opacity) return layer;
        const keyframes = { ...layer.keyframes, [frame]: { ...current, opacity } };
        return { ...layer, keyframes };
      });
      if (layers.every((layer, i) => layer === s.layers[i])) return s;
      const continuous = gesture?.last === s.layers;
      if (gesture) gesture.last = layers;
      return { layers, isDirty: true, undoStack: continuous ? s.undoStack : pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [] };
    }),
  updateNodePosition: (id, nodeX, nodeY) =>
    set((s) => ({
      layers: s.layers.map((l) => (l.id === id ? { ...l, nodeX, nodeY } : l)),
      isDirty: true
    })),
  pushUndoSnapshot: () =>
    set((s) => ({
      undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
      redoStack: []
    })),
  ...createStrokeSlice(set),
  toggleTimelapseRecording: () => set((s) => ({ timelapseRecording: !s.timelapseRecording })),
  setTimelapseRootDir: (timelapseRootDir) => set({ timelapseRootDir }),
  ...createCurrentFrameSlice(set),
} satisfies Partial<HarmonyState>);
