import type { Stroke } from '../../types/harmony';

export function canSlice(st: Stroke) {
  return st.preset==='air_soft' && (st.tool==='brush' || (st.tool==='eraser' && !!st.dabErase)) && !st.clipPolys?.length && !st.pressureMapping?.stamp;
}

// Committed strokes and frame arrays are immutable. A cancelled scan must
// never memoize a partial sum as the cost of a whole stroke.
const airbrushCost = new WeakMap<Stroke,number>();
const dense = new WeakMap<Stroke[],boolean>();
const threshold = 12000;

export function* needsSlices(strokes: Stroke[]): Generator<void,boolean> {
  const hit = dense.get(strokes);
  if (hit !== undefined) return hit;
  let cost = 0, remaining = 256;
  for (const st of strokes) {
    if (--remaining === 0) { yield; remaining = 256; }
    if (!canSlice(st)) continue;
    let subtotal = airbrushCost.get(st);
    if (subtotal === undefined) {
      subtotal = 0;
      const step = Math.max(.65, st.size * .12);
      for (let j = 1; j < st.points.length; j++) {
        if (--remaining === 0) { yield; remaining = 256; }
        const a = st.points[j-1], b = st.points[j];
        subtotal += Math.hypot(a.x-b.x, a.y-b.y) / step;
        if (cost + subtotal > threshold) {
          if (subtotal > threshold) airbrushCost.set(st, subtotal);
          dense.set(strokes, true);
          return true;
        }
      }
      airbrushCost.set(st, subtotal);
    }
    cost += subtotal;
    if (cost > threshold) break;
  }
  dense.set(strokes, cost > threshold);
  return cost > threshold;
}
