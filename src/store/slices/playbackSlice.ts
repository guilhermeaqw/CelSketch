import { changeSheet } from '../warmupSheets';
import { isWarmup } from '../isWarmup';
import type { HarmonySet, HarmonyState } from '../types';
import { pushHistory } from '../historyBudget';
import { makeSnapshot } from '../storeHelpers';
import { indexFrames, lowerBound } from '../../utils/frameIndex';

type PlaybackActions = Pick<HarmonyState,
  'setCurrentFrame' |
  'nextFrame' |
  'jumpToNextDrawing' |
  'jumpToPrevDrawing' |
  'prevFrame' |
  'setFps' |
  'setTotalFrames' |
  'setPlayRange' |
  'togglePlay' |
  'setIsPlaying' |
  'toggleLoop'
>;

function adjacentDrawing(state: HarmonyState, direction: 1 | -1) {
  if (isWarmup(state)) return changeSheet(state,state.currentFrame+direction);
  const layer = state.layers.find(item => item.id === state.activeLayerId);
  if (!layer) return state;
  const { drawn } = indexFrames(layer.frames);
  if (!drawn.length) return state;
  const index = direction === 1 ? lowerBound(drawn, state.currentFrame + 1)
    : lowerBound(drawn, state.currentFrame) - 1;
  return { currentFrame: drawn[(index + drawn.length) % drawn.length] };
}

export const playbackSlice = (set: HarmonySet): PlaybackActions => ({
  setCurrentFrame: (frame) =>
    set((s) => isWarmup(s) ? changeSheet(s,frame) : ({
      currentFrame: Math.max(1, Math.min(s.totalFrames, frame))
    })),
  nextFrame: () =>
    set((s) => {
      if (isWarmup(s)) return changeSheet(s,s.currentFrame+1);
      if (s.isPlaying) {
        const next = s.currentFrame + 1;
        if (next > s.playEnd) {
          return { currentFrame: s.loopPlayback ? s.playStart : s.playEnd };
        }
        return { currentFrame: next < s.playStart ? s.playStart : next };
      }
      return {
        currentFrame: s.currentFrame >= s.totalFrames ? (s.loopPlayback ? 1 : s.totalFrames) : s.currentFrame + 1
      };
    }),
  jumpToNextDrawing: () => set(s => adjacentDrawing(s, 1)),
  jumpToPrevDrawing: () => set(s => adjacentDrawing(s, -1)),
  prevFrame: () =>
    set((s) => isWarmup(s) ? changeSheet(s,s.currentFrame-1) : ({
      currentFrame: s.currentFrame <= 1 ? (s.loopPlayback ? s.totalFrames : 1) : s.currentFrame - 1
    })),
  setFps: (fps) =>
    set((s) => {
      if (!Number.isFinite(fps)) return s;
      return { fps: Math.max(1, Math.min(120, Math.round(fps))), isDirty: true };
    }),
  setTotalFrames: (totalFrames) =>
    set((s) => {
      if (isWarmup(s) || !Number.isFinite(totalFrames)) return s;
      const clamped = Math.max(1, Math.min(1000, Math.round(totalFrames)));
      if (s.totalFrames === clamped) return s;
      return {
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [],
        totalFrames: clamped,
        playEnd: Math.min(s.playEnd, clamped),
        playStart: Math.min(s.playStart, clamped),
        currentFrame: Math.min(s.currentFrame, clamped),
        isDirty: true
      };
    }),
  setPlayRange: (start, end) =>
    set((s) => {
      if (!Number.isFinite(start) || !Number.isFinite(end)) return s;
      const clampedStart = Math.max(1, Math.min(s.totalFrames, Math.round(start)));
      const clampedEnd = Math.max(clampedStart, Math.min(s.totalFrames, Math.round(end)));
      if (s.playStart === clampedStart && s.playEnd === clampedEnd) return s;
      return { undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [], playStart: clampedStart, playEnd: clampedEnd, isDirty: true };
    }),
  togglePlay: () =>
    set((s) => {
      if (isWarmup(s)) return s;
      if (!s.isPlaying) {
        const outOfRange =
          s.currentFrame < s.playStart ||
          s.currentFrame > s.playEnd ||
          (!s.loopPlayback && s.currentFrame >= s.playEnd);
        return { isPlaying: true, currentFrame: outOfRange ? s.playStart : s.currentFrame };
      }
      return { isPlaying: false };
    }),
  setIsPlaying: (isPlaying) => set(s=>isPlaying && isWarmup(s) ? s : { isPlaying }),
  toggleLoop: () => set((s) => ({ loopPlayback: !s.loopPlayback })),
});
