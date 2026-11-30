import type { DrawingLayer } from '../types/harmony';

type FrameMap = DrawingLayer['frames'];
const indexes = new WeakMap<FrameMap, { starts: number[]; drawn: number[] }>();

// Store edits replace the frame map. Undo reuses older maps and their indexes.
export function indexFrames(frames: FrameMap) {
  let index = indexes.get(frames);
  if (!index) {
    const starts = Object.keys(frames).map(Number).filter(f => Number.isInteger(f) && f > 0).sort((a, b) => a - b);
    index = { starts, drawn: starts.filter(f => frames[f]?.length > 0) };
    indexes.set(frames, index);
  }
  return index;
}

export function lowerBound(frames: readonly number[], target: number) {
  let low = 0;
  let high = frames.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (frames[mid] < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function getEffectiveCelSourceFrame(layer: DrawingLayer, frame: number): number {
  if (layer.frames[frame] !== undefined) return frame;
  if (!layer.holdFrames && !layer.celDurations) return 0;
  const { starts } = indexFrames(layer.frames);
  const previous = starts[lowerBound(starts, frame) - 1];
  if (!previous) return 0;
  return layer.holdFrames || frame < previous + (layer.celDurations?.[previous] || 1) ? previous : 0;
}

export function getEffectiveFrameStrokes(layer: DrawingLayer, frame: number) {
  const source = getEffectiveCelSourceFrame(layer, frame);
  return source ? layer.frames[source] : [];
}
