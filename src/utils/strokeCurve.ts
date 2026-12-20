import { type Point } from '../types/harmony';
import { smoothPoints, subdivideCurve } from './brushGeometry';

// Reuse geometry across repaints. Live strokes can edit samples in place,
// so array identity and length alone cannot validate a cached curve.
type CurveEntry = { smoothing: number; samples: Point[]; curve: Point[] };
const curveCache = new Map<Point[], CurveEntry>();
// A long held stroke must stay cacheable: at 32768 a >16k-point stroke
// never cached and repaid smooth+subdivide (plus allocations) on every
// repaint, which is exactly the progressive freeze while holding the pen.
const curveBudget = 262144;
let cachedPoints = 0;

export function strokeCurve(points: Point[], smoothing: number): Point[] {
  const cached = curveCache.get(points);
  if (cached) {
    curveCache.delete(points);
    const { samples, curve } = cached;
    if (cached.smoothing === smoothing && samples.length === points.length &&
        samples.every((p, i) => {
          const q = points[i];
          return p.x === q.x && p.y === q.y && p.pressure === q.pressure && p.elapsedMs === q.elapsedMs;
        })) {
      curveCache.set(points, cached);
      return curve;
    }
    cachedPoints -= samples.length + curve.length;
  }

  const curve = subdivideCurve(smoothPoints(points, smoothing));
  const cost = points.length + curve.length;
  if (points.length < 16 || cost > curveBudget || curve === points) return curve;
  while (cachedPoints + cost > curveBudget) {
    const oldest = curveCache.keys().next().value!;
    const entry = curveCache.get(oldest)!;
    cachedPoints -= entry.samples.length + entry.curve.length;
    curveCache.delete(oldest);
  }
  const samples = points.map(({ x, y, pressure, elapsedMs }) => ({ x, y, pressure, elapsedMs }));
  // Subdivision can retain the original endpoints. Isolate them from later edits.
  curve[0] = { ...curve[0] };
  curve[curve.length - 1] = { ...curve[curve.length - 1] };
  curveCache.set(points, { smoothing, samples, curve });
  cachedPoints += cost;
  return curve;
}
