import type { Stroke } from '../../types/harmony';

type Matrix = Pick<DOMMatrixReadOnly, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>;
type Extents = { left: number; top: number; right: number; bottom: number };

// Committed strokes are immutable. Keep only the latest layer transform per
// stroke so animated layers cannot accumulate a cache entry for every frame.
const cache = new WeakMap<Stroke, Matrix & Extents & { scale: number }>();

export function navigatorStrokeBounds(stroke: Stroke, matrix: Matrix, scale: number): Readonly<Extents> {
  const { a, b, c, d, e, f } = matrix;
  const hit = cache.get(stroke);
  if (hit && hit.a === a && hit.b === b && hit.c === c && hit.d === d &&
      hit.e === e && hit.f === f && hit.scale === scale) return hit;

  // Rotating a local bounding box would add empty corners to the preview.
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  function include(u: number, v: number, pad: number) {
    const x = a * u + c * v + e, y = b * u + d * v + f;
    left = Math.min(left, x - pad);
    top = Math.min(top, y - pad);
    right = Math.max(right, x + pad);
    bottom = Math.max(bottom, y + pad);
  }
  const pad = stroke.size * scale;
  for (const point of stroke.points) include(point.x, point.y, pad);
  if (stroke.imageX != null && stroke.imageY != null) {
    include(stroke.imageX + (stroke.imageW || 0), stroke.imageY + (stroke.imageH || 0), 0);
  }
  const bounds = { a, b, c, d, e, f, scale, left, top, right, bottom };
  cache.set(stroke, bounds);
  return bounds;
}
