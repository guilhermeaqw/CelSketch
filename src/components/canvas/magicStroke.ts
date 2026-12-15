import type { Point, Stroke } from '../../types/harmony';

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// Work only on the final freehand gesture. Preserve sample count, dynamics and IDs.
function refine(points: Point[]) {
  const start = points[0], end = points[points.length - 1];
  const chord = distance(start, end);
  let length = 0, deviation = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    length += distance(points[i - 1], p);
    deviation = Math.max(deviation, Math.abs(
      (p.x - start.x) * (end.y - start.y) - (p.y - start.y) * (end.x - start.x)
    ));
  }
  if (!Number.isFinite(length) || length < 2) return points;
  const straight = length <= chord * 1.12 && deviation <= chord * chord * 0.055;
  let travelled = 0;
  return points.map((p, i) => {
    if (!i || i === points.length - 1) return p;
    const prev = points[i - 1], next = points[i + 1];
    const before = distance(prev, p), after = distance(p, next);
    travelled += before;
    if (straight) {
      const t = travelled / length;
      return { ...p, x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) };
    }
    // Weighted smoothing avoids shifting samples toward sparse parts of the path.
    if (!before || !after || distance(prev, next) < 0.72 * (before + after)) return p;
    const t = before / (before + after);
    return {
      ...p,
      x: p.x + 0.65 * (prev.x + t * (next.x - prev.x) - p.x),
      y: p.y + 0.65 * (prev.y + t * (next.y - prev.y) - p.y)
    };
  });
}

export function magicStrokeUpdates(strokes: readonly Stroke[], artLayer: Stroke['artLayer']): Stroke[] {
  const last = strokes[strokes.length - 1];
  if (!last || last.artLayer !== artLayer || !['brush', 'pencil'].includes(last.tool) || last.points.length < 3) return [];
  const sourceId = last.id.replace(/-sym\d*$/, '');
  const start = strokes.findIndex(st=>st.id===sourceId);
  if(start<0)return [];
  const originals=strokes.slice(start);
  if(originals.some((st,i)=>(i>0 && st.id.replace(/-sym\d*$/, '')!==sourceId) ||
    st.tool!==last.tool || st.artLayer!==artLayer || st.points.length!==last.points.length))return [];
  const updated = originals.map(st => ({ ...st, points: refine(st.points) }));
  return updated.some((st, index) => {
    const source = originals[index];
    return st.points.some((p, i) => distance(p, source.points[i]) > 1e-6);
  }) ? updated : [];
}
