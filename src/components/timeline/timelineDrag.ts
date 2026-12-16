import type { HarmonyState } from '../../store/useHarmonyStore';
import { indexFrames, lowerBound } from '../../utils/frameIndex';

export type DragKind = 'move' | 'camera' | 'resize';
export type DragPreview =
  | { kind: 'move' | 'camera'; dragged: boolean }
  | { kind: 'resize'; layerId: string; startFrame: number; duration: number; x: number; y: number };

type Origin = { clientX: number; pointerId: number; currentTarget: HTMLDivElement };

// Own the pointer until release. Preview changes stay out of the scene and undo stack.
export function trackTimelineDrag(
  host: Window, origin: Origin, layerId: string, startFrame: number, kind: DragKind,
  frameAt: (x: number) => number, getState: () => HarmonyState, preview: (value: DragPreview | null) => void,
  selectDestination: (layerId: string, frame: number) => void
) {
  const { clientX: startX, currentTarget: target } = origin;
  const { activeSceneId, layers, totalFrames, timelineCellWidth } = getState();
  const layer = layers.find(l => l.id === layerId);
  if (!layer || layer.locked || (kind === 'resize' && (layer.adjustment || layer.type === 'folder'))) return null;
  const y = target.getBoundingClientRect().top;
  let maxDuration = totalFrames - startFrame + 1;
  if (kind === 'resize') {
    const { starts } = indexFrames(layer.frames);
    const next = starts[lowerBound(starts, startFrame + 1)];
    if (next !== undefined) maxDuration = Math.min(maxDuration, next - startFrame);
  }
  const original = Math.max(1, Math.min(maxDuration, layer.celDurations?.[startFrame] || 1));
  let duration = original;
  let dragged = false;
  function show(x: number) {
    preview(kind === 'resize' ? { kind, layerId, startFrame, duration, x, y } : { kind, dragged });
  }
  function move(e: PointerEvent) {
    if (kind === 'resize') {
      duration = Math.max(1, Math.min(maxDuration, frameAt(e.clientX) - startFrame + 1));
      show(e.clientX);
    } else if (!dragged && Math.abs(e.clientX - startX) >= 5) {
      dragged = true;
      show(e.clientX);
    }
  }
  function commit(e: PointerEvent) {
    const state = getState();
    if (!layer || state.activeSceneId !== activeSceneId || state.totalFrames !== totalFrames ||
        state.layers.find(l => l.id === layerId) !== layer) return;
    if (kind === 'resize') {
      if (duration === original) return;
      state.pushUndoSnapshot();
      state.setCelDuration(layerId, startFrame, duration);
      return;
    }
    if (!dragged) return;
    const delta = Math.round((e.clientX - startX) / timelineCellWidth);
    const to = Math.max(1, Math.min(totalFrames, startFrame + delta));
    if (to === startFrame) return;
    if (kind === 'camera') {
      if (!layer.cameraKeyframes?.[startFrame]) return;
      state.moveCameraKeyframe(layerId, startFrame, to);
      state.setCurrentFrame(to);
    } else {
      if (layer.frames[startFrame] === undefined || layer.adjustment || layer.type === 'folder') return;
      state.moveCelFrame(layerId, startFrame, to);
    }
    selectDestination(layerId, to);
  }
  show(startX);
  return captureDrag(host, origin, move, commit, () => preview(null));
}

function captureDrag(host: Window, origin: Origin, update: (e: PointerEvent) => void,
  commit: (e: PointerEvent) => void, clear: () => void) {
  const { pointerId, currentTarget: target } = origin;
  let active = true;
  function move(e: PointerEvent) {
    if (active && e.pointerId === pointerId) update(e);
  }
  function stop() {
    if (!active) return;
    active = false;
    host.removeEventListener('pointermove', move);
    host.removeEventListener('pointerup', finish);
    host.removeEventListener('pointercancel', finish);
    host.removeEventListener('blur', stop);
    target.removeEventListener('lostpointercapture', finish);
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    clear();
  }
  function finish(e: PointerEvent) {
    if (!active || e.pointerId !== pointerId) return;
    stop();
    if (e.type !== 'pointerup') return;
    commit(e);
  }
  // Synthetic events may have no active native pointer. Window listeners still work.
  try { target.setPointerCapture(pointerId); } catch { /* no native capture */ }
  target.addEventListener('lostpointercapture', finish);
  host.addEventListener('pointermove', move);
  host.addEventListener('pointerup', finish);
  host.addEventListener('pointercancel', finish);
  host.addEventListener('blur', stop);
  return stop;
}

export type RulerGesture = 'scrub' | 'prev' | 'next' | 'start' | 'end';

export function trackRulerDrag(
  host: Window, origin: Origin, kind: RulerGesture, frameAt: (x: number) => number,
  getState: () => HarmonyState, scrub: (frame: number) => void,
  preview: (range: [number, number] | null) => void, clear: () => void
) {
  const { activeSceneId, totalFrames, playStart, playEnd } = getState();
  let range: [number, number] | null = null;
  function update(x: number, initial = false) {
    const state = getState();
    if (state.activeSceneId !== activeSceneId || state.totalFrames !== totalFrames) return;
    const frame = frameAt(x);
    switch (kind) {
      case 'scrub':
        if (initial || frame !== state.currentFrame) {
          state.setCurrentFrame(frame);
          scrub(frame);
        }
        break;
      case 'prev':
        state.setOnionRange(Math.max(0, Math.min(8, state.currentFrame - frame)), state.onionNext);
        break;
      case 'next':
        state.setOnionRange(state.onionPrev, Math.max(0, Math.min(8, frame - state.currentFrame)));
        break;
      case 'start':
      case 'end':
        range = kind === 'start' ? [Math.min(frame, playEnd), playEnd] : [playStart, Math.max(frame, playStart)];
        preview(range);
        break;
    }
  }
  function commit() {
    const state = getState();
    if (range && state.activeSceneId === activeSceneId && state.totalFrames === totalFrames &&
        state.playStart === playStart && state.playEnd === playEnd) state.setPlayRange(...range);
  }
  if (kind === 'scrub') update(origin.clientX, true);
  return captureDrag(host, origin, e => update(e.clientX), commit, clear);
}
