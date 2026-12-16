import type { DrawingLayer, Stroke } from '../types/harmony';

/**
 * Auto-split/trim any earlier stretched Cel that overlaps targetFrame:
 * e.g. Cel at F1 stretched 8f (1..8) -> creating a new Cel at F4 cleanly splits it into F1 (3f) + F4 (5f)!
 */
export function splitCelDurationsAt(
  celDurations: Record<number, number> | undefined,
  targetFrame: number,
  inheritRemainder = true
): Record<number, number> {
  const next = { ...(celDurations || {}) };
  for (const [k, rawDur] of Object.entries(next)) {
    const start = Number(k);
    const dur = Math.max(1, rawDur || 1);
    const end = start + dur - 1;
    if (start < targetFrame && end >= targetFrame) {
      next[start] = Math.max(1, targetFrame - start);
      if (inheritRemainder && !next[targetFrame]) {
        const remainder = end - targetFrame + 1;
        if (remainder > 1) {
          next[targetFrame] = remainder;
        }
      }
    }
  }
  return next;
}

/**
 * Single source of truth for resolving which strokes are visible on `frame` for `layer`.
 * Explicit blank frames (`layer.frames[frame] = []`) stop earlier celDurations & holdFrames,
 * matching `getEffectiveFrameStrokes` in `layerResolver.ts`!
 */
export { getEffectiveFrameStrokes as resolveEffectiveStrokes } from '../utils/frameIndex';

export function normalizeCelDurations(
  frames: Record<number, Stroke[]>,
  celDurations?: Record<number, number>
): Record<number, number> {
  if (!celDurations) return {};
  const frameKeys = Object.keys(frames)
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  const nextFrameByStart = new Map<number, number>();
  for (let i = 0; i < frameKeys.length - 1; i++) {
    nextFrameByStart.set(frameKeys[i], frameKeys[i + 1]);
  }
  const out: Record<number, number> = {};
  for (const [k, rawDur] of Object.entries(celDurations)) {
    const start = Number(k);
    if (frames[start] === undefined) continue;
    let dur = Math.max(1, Math.round(rawDur || 1));
    const nextStart = nextFrameByStart.get(start);
    if (nextStart !== undefined) {
      dur = Math.min(dur, Math.max(1, nextStart - start));
    }
    if (dur > 1) out[start] = dur;
  }
  return out;
}
export function findCoveringCelStart(layer: DrawingLayer, frame: number): number | null {
  if (layer.frames[frame] !== undefined) return frame;
  for (let f = frame - 1; f >= 1; f--) {
    if (layer.frames[f] !== undefined) {
      const dur = Math.max(1, layer.celDurations?.[f] ?? 1);
      return f + dur - 1 >= frame ? f : null;
    }
  }
  return null;
}

export function shiftRecordKeys<T>(rec: Record<number, T> | undefined, fromFrame: number, delta: number): Record<number, T> {
  const out: Record<number, T> = {};
  if (!rec) return out;
  for (const [k, v] of Object.entries(rec)) {
    const f = Number(k);
    if (f >= fromFrame) {
      const nf = f + delta;
      if (nf >= 1) out[nf] = v;
    } else {
      out[f] = v;
    }
  }
  return out;
}
