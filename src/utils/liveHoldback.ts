import type { Point } from '../types/harmony';

// Endpoint-hook holdback for incremental dab painting.
//
// The committed render trims tiny touchdown/liftoff hooks
// (brushGeometry.trimEndpointHooks): a first segment under 3px jumping
// backward, or a last segment under 3.5px jumping backward. Stamping those
// points live made the live buffer differ from the committed pixels, so
// pen-up adoption was refused and the whole stroke replayed — exactly on
// the common pen-liftoff jitter.
//
// Instead, live painting stamps only the points that are already known to
// survive trimming, mirroring the trim rules:
// - The last point is held while its segment is under 3.5px (the only case
//   where it can still be trimmed). Once a further point arrives it is an
//   interior point and stamps normally; on pen-up the finalize pass stamps
//   the trimmed tail, so the dab sequence is identical to the committed
//   one-shot render.
// - A touchdown hook is decided by the first three points. While it is
//   still possible (first segment under 3px, fewer than 3 points) or
//   certain but the stroke is too short for the committed trim to apply
//   the start cut (under 5 points: an end trim could still drop the
//   length below 4, which disables the start cut), nothing stamps yet.
//   From 5 points on, the first point is dropped live exactly as the
//   committed trim drops it.
// Held points are at most a few pixels of travel, so the visible tip lag
// is sub-segment; long fast segments stamp immediately.
export function hasStartHook(pts: Point[]): boolean {
  if (pts.length < 3) return false;
  const d1x = pts[1].x - pts[0].x;
  const d1y = pts[1].y - pts[0].y;
  const d2x = pts[2].x - pts[1].x;
  const d2y = pts[2].y - pts[1].y;
  const l1 = Math.hypot(d1x, d1y);
  const l2 = Math.hypot(d2x, d2y);
  return l1 < 3.0 && l2 > 0.5 && (d1x * d2x + d1y * d2y) / (Math.max(0.001, l1) * l2) < -0.15;
}

// Only live append-only sessions may reuse the trimmed array. Key by
// draft, never by the point array (which can live in undo history).
const held = new WeakMap<object, { raw: Point[]; start: number; points: Point[] }>();

export function liveDabPoints(pts: Point[], session?: object): Point[] {
  if (pts.length < 2) return pts.length ? [] : pts;
  let start = 0;
  if (pts.length < 3) {
    // A first segment of 3px or more can never be a touchdown hook.
    if (Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) < 3.0) return [];
  } else if (hasStartHook(pts)) {
    if (pts.length < 5) return [];
    start = 1;
  }
  let end = pts.length;
  const last = pts[end - 1];
  const prev = pts[end - 2];
  if (Math.hypot(last.x - prev.x, last.y - prev.y) < 3.5) end -= 1;
  if (!session || (start === 0 && end === pts.length)) {
    return start === 0 && end === pts.length ? pts : pts.slice(start, end);
  }
  const previous = held.get(session);
  const points = previous?.raw === pts && previous.start === start ? previous.points : [];
  const count = end - start;
  if (points.length > count || points[points.length - 2] !== pts[start + points.length - 2]) {
    points.length = 0;
  }
  for (let i = Math.max(0, points.length - 1); i < count; i++) points[i] = pts[start + i];
  held.set(session, { raw: pts, start, points });
  return points;
}
