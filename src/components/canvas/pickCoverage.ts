import type { Stroke } from '../../types/harmony';
import { committedBounds } from './infiniteView';

// Test the transformed bounds against the entire probe, including edge
// antialiasing. Unknown footprints always take the exact replay path.
function footprint(stroke: Stroke) {
  if (!stroke.points.length || stroke.pressureMapping?.stamp || stroke.shapeRotationRad ||
      stroke.extraPolys?.length || stroke.mirroredStampWidth !== undefined) return undefined;
  switch (stroke.tool) {
    case 'brush': case 'pencil': case 'eraser': case 'line': break;
    default: return undefined;
  }
  const box = committedBounds(stroke);
  return box.long ? undefined : box;
}

export function touchesProbe(stroke: Stroke, m: DOMMatrix, scale: number): boolean {
  const box = footprint(stroke);
  if (!box) return true;
  const { x, y, rx, ry } = box;
  const pad = 32 + scale * stroke.size * 4;
  const cx = m.a*x + m.c*y + m.e;
  const cy = m.b*x + m.d*y + m.f;
  const ex = Math.abs(m.a)*rx + Math.abs(m.c)*ry + pad;
  const ey = Math.abs(m.b)*rx + Math.abs(m.d)*ry + pad;
  return !(cx + ex < 0 || cy + ey < 0 || cx - ex > 7 || cy - ey > 7);
}

// Each committed cel has an immutable array. Held exposures share its index,
// edits get a new one, and undo can reuse the previous array.
type Grid = Map<string, number[]>;
type Coverage = {
  left: number; right: number; top: number; bottom: number;
  rx: number; ry: number; size: number;
};
type Index = { levels?: Map<number, Grid>; always: number[]; coverage: Coverage };
const indexes = new WeakMap<readonly Stroke[], Index>();

// Bound centers and radii separately to preserve touchesProbe's arithmetic
// even for reflections, shear and large translations. Keep edge contacts.
function outside(box: Coverage, m: DOMMatrix, scale: number) {
  const { left, right, top, bottom, rx, ry, size } = box;
  const { a, b, c, d, e, f } = m;
  const pad = 32 + scale * size * 4;
  const ex = Math.abs(a)*rx + Math.abs(c)*ry + pad;
  const ey = Math.abs(b)*rx + Math.abs(d)*ry + pad;
  return a*(a < 0 ? left : right) + c*(c < 0 ? top : bottom) + e + ex < 0 ||
    a*(a < 0 ? right : left) + c*(c < 0 ? bottom : top) + e - ex > 7 ||
    b*(b < 0 ? left : right) + d*(d < 0 ? top : bottom) + f + ey < 0 ||
    b*(b < 0 ? right : left) + d*(d < 0 ? bottom : top) + f - ey > 7;
}

function indexCel(strokes: readonly Stroke[]) {
  const cached = indexes.get(strokes);
  if (cached) return cached;
  const levels = strokes.length >= 64 ? new Map<number, Grid>() : undefined;
  const coverage = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity,
    rx: 0, ry: 0, size: 0 };
  const index: Index = { levels, always: [], coverage };
  strokes.forEach((stroke, i) => {
    const box = footprint(stroke);
    if (!box || ![box.x, box.y, box.rx, box.ry, stroke.size].every(Number.isFinite)) {
      index.always.push(i);
      return;
    }
    coverage.left = Math.min(coverage.left, box.x);
    coverage.right = Math.max(coverage.right, box.x);
    coverage.top = Math.min(coverage.top, box.y);
    coverage.bottom = Math.max(coverage.bottom, box.y);
    coverage.rx = Math.max(coverage.rx, box.rx);
    coverage.ry = Math.max(coverage.ry, box.ry);
    coverage.size = Math.max(coverage.size, stroke.size);
    if (!levels) return;
    // Store each center once. Larger footprints use coarser grids so a
    // single wide stroke cannot inflate the search for all the others.
    const extent = Math.max(16, box.rx, box.ry, 4 * stroke.size);
    const step = 8 * 2 ** Math.ceil(Math.log2(extent));
    let grid = levels.get(step);
    if (!grid) levels.set(step, grid = new Map());
    const key = Math.floor(box.x / step) + ':' + Math.floor(box.y / step);
    const bucket = grid.get(key);
    if (bucket) bucket.push(i);
    else grid.set(key, [i]);
  });
  indexes.set(strokes, index);
  return index;
}

function candidates(strokes: readonly Stroke[], m: DOMMatrix, scale: number) {
  if (!strokes.length) return;
  const index = indexCel(strokes);
  if (index.always.length === strokes.length) return;
  if (outside(index.coverage, m, scale)) return index.always;
  if (!index.levels || index.always.length >= strokes.length / 2) return;
  const { a, b, c, d, e, f } = m;
  const det = a * d - b * c;
  if (!det || !Number.isFinite(det)) return;
  const x = (d * (3.5 - e) - c * (3.5 - f)) / det;
  const y = (a * (3.5 - f) - b * (3.5 - e)) / det;
  const ids = index.always.slice();
  for (const [step, grid] of index.levels) {
    // Bound the very same screen-space AABB as touchesProbe, then map
    // its half-extents back through the absolute inverse linear transform.
    const radius = step / 8;
    const pad = 32 + 3.5 + scale * radius;
    const ex = (Math.abs(a) + Math.abs(c)) * radius + pad;
    const ey = (Math.abs(b) + Math.abs(d)) * radius + pad;
    const dx = (Math.abs(d) * ex + Math.abs(c) * ey) / Math.abs(det);
    const dy = (Math.abs(b) * ex + Math.abs(a) * ey) / Math.abs(det);
    const left = Math.floor((x - dx) / step);
    const right = Math.floor((x + dx) / step);
    const top = Math.floor((y - dy) / step);
    const bottom = Math.floor((y + dy) / step);
    // Fall back for extreme zoom, unsafe coordinates or dense cells.
    if (![left, right, top, bottom].every(Number.isSafeInteger) ||
        (right - left + 1) * (bottom - top + 1) > 256) return;
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const bucket = grid.get(col + ':' + row);
        if (!bucket) continue;
        if (ids.length + bucket.length >= strokes.length / 2) return;
        for (const i of bucket) ids.push(i);
      }
    }
  }
  return ids.sort((a, b) => a - b);
}

export function strokesAtProbe(strokes: readonly Stroke[], matrix: DOMMatrix) {
  const scale = Math.hypot(matrix.a, matrix.b);
  const ids = candidates(strokes, matrix, scale);
  const touches = (stroke: Stroke) => touchesProbe(stroke, matrix, scale);
  if (!ids) return strokes.filter(touches);
  const result: Stroke[] = [];
  for (const i of ids) {
    const stroke = strokes[i];
    if (touches(stroke)) result.push(stroke);
  }
  return result;
}
