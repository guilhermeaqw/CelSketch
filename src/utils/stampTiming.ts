import type { Stamp } from './stampLibrary';

// Stamps can share media. Replace the durations array when editing its values.
const frameEnds = new WeakMap<number[], Float64Array>();

export function frameAt(stamp: Stamp, ms: number): number {
  const { frames, durations, speed } = stamp;
  if (frames.length < 2 || !durations.length) return 0;

  let ends = frameEnds.get(durations);
  if (!ends || ends.length !== durations.length) {
    ends = new Float64Array(durations.length);
    let total = 0;
    for (let i = 0; i < durations.length; i++) {
      total += durations[i];
      ends[i] = total;
    }
    frameEnds.set(durations, ends);
  }

  const t = (ms * speed) % ends[ends.length - 1];
  // The first end strictly after t skips zero-length frames at boundaries.
  let lo = 0;
  let hi = ends.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (t < ends[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo < ends.length && lo < frames.length ? lo : 0;
}
