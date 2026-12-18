import type { Stroke } from '../../types/harmony';

type Matrix = Pick<DOMMatrixReadOnly, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>;
type Extents = { left: number; top: number; right: number; bottom: number };

// Committed strokes are immutable. Keep only the latest layer transform per
// stroke so animated layers cannot accumulate a cache entry for every frame.
type Entry = Matrix & Extents & { scale: number };
const cache = new WeakMap<Stroke, Entry>();
const cells = new WeakMap<readonly Stroke[], Entry>();

function matches(hit: Entry | undefined, m: Matrix, scale: number): hit is Entry {
  return !!hit && hit.a === m.a && hit.b === m.b && hit.c === m.c && hit.d === m.d &&
    hit.e === m.e && hit.f === m.f && hit.scale === scale;
}

// Held frames share their committed stroke array. Publish only complete measurements.
export function* navigatorCelBounds(strokes: readonly Stroke[], matrix: Matrix, scale: number,
  expired: () => boolean, reset: () => void): Generator<void, Readonly<Extents>> {
  const hit = cells.get(strokes);
  if (matches(hit, matrix, scale)) return hit;
  const { a, b, c, d, e, f } = matrix;
  const result = { a, b, c, d, e, f, scale, left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let i = 0; i < strokes.length; i++) {
    const stroke = strokes[i];
    const box = stroke.points.length >= 1024
      ? yield* measure(stroke, result, scale, expired, reset)
      : navigatorStrokeBounds(stroke, result, scale);
    result.left = Math.min(result.left, box.left);
    result.top = Math.min(result.top, box.top);
    result.right = Math.max(result.right, box.right);
    result.bottom = Math.max(result.bottom, box.bottom);
    if ((i & 31) === 31 && expired()) { yield; reset(); }
  }
  cells.set(strokes, result);
  return result;
}

export function navigatorStrokeBounds(stroke: Stroke, matrix: Matrix, scale: number): Readonly<Extents> {
  const hit = cache.get(stroke);
  if (matches(hit, matrix, scale)) return hit;
  const job = measure(stroke, matrix, scale);
  let step = job.next();
  while (!step.done) step = job.next();
  return step.value;
}

function* measure(stroke: Stroke, matrix: Matrix, scale: number,
  expired?: () => boolean, reset?: () => void): Generator<void, Readonly<Extents>> {
  const hit = cache.get(stroke);
  if (matches(hit, matrix, scale)) return hit;
  const { a, b, c, d, e, f } = matrix;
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
  let count = 0;
  for (const point of stroke.points) {
    include(point.x, point.y, pad);
    if (++count % 1024 === 0 && expired?.()) { yield; reset?.(); }
  }
  if (stroke.imageX != null && stroke.imageY != null) {
    include(stroke.imageX + (stroke.imageW || 0), stroke.imageY + (stroke.imageH || 0), 0);
  }
  const bounds = { a, b, c, d, e, f, scale, left, top, right, bottom };
  cache.set(stroke, bounds);
  return bounds;
}
