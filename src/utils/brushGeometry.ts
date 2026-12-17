import { hexToRgbTuple } from './brushColor';
import type { Point } from '../types/harmony';
export { hash2d, getProceduralTip, getBinaryCircleStamp } from './brushTips';
export { fillTwoCircleCapsule, renderVariableWidthRibbon } from './variableRibbon';



export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgbTuple(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Trim tiny pen-liftoff / touchdown micro-hooks (1–3px backward jitters common on Windows Wacom/Huion drivers)
 * so stroke tips stay crisp and never curl into a fishhook.
 */
export function trimEndpointHooks(pts: Point[]): Point[] {
  if (pts.length < 4) return pts;
  let start = 0;
  let end = pts.length;

  // Trim tiny backward hook on pen-up (last point jumping < 3.5px against incoming tangent)
  if (end - start >= 4) {
    const pLast = pts[end - 1];
    const pPrev = pts[end - 2];
    const pPrev2 = pts[end - 3];
    const d1x = pPrev.x - pPrev2.x;
    const d1y = pPrev.y - pPrev2.y;
    const d2x = pLast.x - pPrev.x;
    const d2y = pLast.y - pPrev.y;
    const l1 = Math.hypot(d1x, d1y);
    const l2 = Math.hypot(d2x, d2y);
    if (l2 < 3.5 && l1 > 0.5 && (d1x * d2x + d1y * d2y) / (l1 * Math.max(0.001, l2)) < -0.15) {
      end -= 1;
    }
  }

  // Trim tiny backward hook on touchdown
  if (end - start >= 4) {
    const p0 = pts[start];
    const p1 = pts[start + 1];
    const p2 = pts[start + 2];
    const d1x = p1.x - p0.x;
    const d1y = p1.y - p0.y;
    const d2x = p2.x - p1.x;
    const d2y = p2.y - p1.y;
    const l1 = Math.hypot(d1x, d1y);
    const l2 = Math.hypot(d2x, d2y);
    if (l1 < 3.0 && l2 > 0.5 && (d1x * d2x + d1y * d2y) / (Math.max(0.001, l1) * l2) < -0.15) {
      start += 1;
    }
  }

  return start === 0 && end === pts.length ? pts : pts.slice(start, end);
}

// Keep untimed strokes untimed, including segments with only one known timestamp.
export function interpolateElapsedMs(a: Point, b: Point, t: number): number | undefined {
  if (t === 0) return a.elapsedMs;
  if (t === 1) return b.elapsedMs;
  if (a.elapsedMs === undefined || b.elapsedMs === undefined) return undefined;
  return a.elapsedMs + (b.elapsedMs - a.elapsedMs) * t;
}

export function smoothPoints(pts: Point[], strength: number, maxPassesOverride?: number): Point[] {
  return smoothSpaced(spaceControls(pts, strength), strength, maxPassesOverride);
}

export function spaceControls(pts: Point[], strength: number): Point[] {
  const cleaned = trimEndpointHooks(pts);
  if (cleaned.length < 3 || strength <= 0) return cleaned;

  // Normalize point spacing first so 240Hz tablets and 60Hz mice smooth identically!
  const spaced: Point[] = [cleaned[0]];
  let acc = 0;
  const targetStep = 2.6;
  for (let i = 1; i < cleaned.length; i++) {
    const a = cleaned[i - 1];
    const b = cleaned[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d < 0.001) continue;
    acc += d;
    if (acc >= targetStep || i === cleaned.length - 1) {
      spaced.push(b);
      acc = 0;
    }
  }
  return spaced;
}

// Each pass extends the smoothing dependency by one sample on each side.
export function smoothingPasses(strength: number) {
  return strength <= 0 ? 0 : strength > 50 ? 2 : 1;
}

export function smoothSpaced(spaced: Point[], strength: number, maxPassesOverride?: number): Point[] {
  if (spaced.length < 3 || strength <= 0) return spaced;

  // Gentle micro-smoothing (1-2 passes max) preserving endpoints and sharp intentional corners
  const rawPasses = smoothingPasses(strength);
  const passes = maxPassesOverride !== undefined ? Math.min(rawPasses, maxPassesOverride) : rawPasses;
  // Never mutate the input. The first pass reads the original samples directly.
  const copyPoint = (p: Point) => {
    const copy: Point & { pressure: number } = { x: p.x, y: p.y, pressure: p.pressure ?? 1 };
    if (p.elapsedMs !== undefined) copy.elapsedMs = p.elapsedMs;
    return copy;
  };
  if (passes <= 0) return spaced.map(copyPoint);
  let cur: Point[] = spaced;

  for (let pass = 0; pass < passes; pass++) {
    const next = cur.map(copyPoint);
    const last = cur.length - 1;
    let previousLength = Math.hypot(cur[1].x-cur[0].x, cur[1].y-cur[0].y);

    for (let i = 1; i < last; i++) {
      // Preserve sharp intentional V-corners (like anime hair / fold creases) instead of rounding them away
      const v1x = cur[i].x - cur[i - 1].x;
      const v1y = cur[i].y - cur[i - 1].y;
      const v2x = cur[i + 1].x - cur[i].x;
      const v2y = cur[i + 1].y - cur[i].y;
      const l1 = previousLength;
      const l2 = Math.hypot(v2x, v2y);
      previousLength = l2;
      const cosAng = l1 > 0.01 && l2 > 0.01 ? (v1x * v2x + v1y * v2y) / (l1 * l2) : 1;
      const w = cosAng < 0.15 ? 0.06 : 0.25;
      const centerW = 1 - w * 2;
      next[i].x = cur[i - 1].x * w + cur[i].x * centerW + cur[i + 1].x * w;
      next[i].y = cur[i - 1].y * w + cur[i].y * centerW + cur[i + 1].y * w;
      const before = cur[i - 1].elapsedMs;
      const current = cur[i].elapsedMs;
      const after = cur[i + 1].elapsedMs;
      if (before !== undefined && current !== undefined && after !== undefined) {
        next[i].elapsedMs = before * w + current * centerW + after * w;
      }
      next[i].pressure = (cur[i - 1].pressure ?? 1) * 0.22 + (cur[i].pressure ?? 1) * 0.56 + (cur[i + 1].pressure ?? 1) * 0.22;
    }
    cur = next;
  }
  return cur;
}

function midpoint(a: Point, b: Point): Point {
  const point: Point = {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    pressure: ((a.pressure ?? 1) + (b.pressure ?? 1)) / 2
  };
  const time = interpolateElapsedMs(a, b, 0.5);
  if (time !== undefined) point.elapsedMs = time;
  return point;
}

/** Subdivide points along quadratic midpoints for silky-smooth curves. */
export function subdivideCurve(pts: Point[]): Point[] {
  if (pts.length < 3) return pts;
  const result: Point[] = [pts[0]];
  appendCurveSegments(pts, result, 1);
  return result;
}

/** Resume at a control point, recording exclusive output offsets for live previews. */
export function appendCurveSegments(pts: Point[], result: Point[], start: number, ends?: number[]) {
  let p0 = start === 1 ? pts[0] : midpoint(pts[start - 1], pts[start]);
  for (let i = start; i < pts.length - 1; i++) {
    const p1 = pts[i];
    const p2 = i === pts.length - 2 ? pts[i + 1] : midpoint(p1, pts[i + 1]);

    const dist = Math.hypot(p2.x - p0.x, p2.y - p0.y);
    const steps = Math.max(2, Math.min(12, Math.ceil(dist / 2.5)));

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const inv = 1 - t;
      const x = inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x;
      const y = inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y;
      const pressure =
        inv * inv * (p0.pressure ?? 1) +
        2 * inv * t * (p1.pressure ?? 1) +
        t * t * (p2.pressure ?? 1);
      const point: Point = { x, y, pressure };
      if (s === steps && p2.elapsedMs !== undefined) {
        point.elapsedMs = p2.elapsedMs;
      } else if (p0.elapsedMs !== undefined && p1.elapsedMs !== undefined && p2.elapsedMs !== undefined) {
        point.elapsedMs = inv * inv * p0.elapsedMs + 2 * inv * t * p1.elapsedMs + t * t * p2.elapsedMs;
      }
      result.push(point);
    }
    p0 = p2;
    if (ends) ends[i] = result.length;
  }
}

/**
 * Resample a polyline by exact Euclidean arc-length spacing (eliminates speed-dependent dots/blobs)
 */
export interface ResampledPoint extends Point {
  angle: number;
  t: number; // normalized 0..1 progress along stroke
}

// Enough for the full 8192 x 8192 diagonal at the minimum spacing of 0.65 px.
export const MAX_SEGMENT_DABS = 18000;
const MAX_RESAMPLED_INTERVALS = 131072;

export function resampleByDistance(pts: Point[], spacing: number): ResampledPoint[] {
  if (pts.length === 0) return [];
  if (pts.length === 1) {
    return [{ ...pts[0], angle: 0, t: 0 }];
  }
  const out: ResampledPoint[] = [];
  // Keep the exact double-precision lengths for the second pass. Scratch
  // storage is local to this call and capped at 1 MiB for oversized imports.
  const lengths = pts.length >= 64
    ? new Float64Array(Math.min(pts.length - 1, MAX_RESAMPLED_INTERVALS))
    : undefined;
  let totalDist = 0;
  for (let i = 1; i < pts.length; i++) {
    const length = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (lengths && i <= lengths.length) lengths[i - 1] = length;
    totalDist += length;
  }
  if (!Number.isFinite(totalDist)) return [];
  const step = Math.max(0.65, Number.isFinite(spacing) ? spacing : 0.65, totalDist / MAX_RESAMPLED_INTERVALS);
  if (totalDist < 0.001) {
    return [{ ...pts[0], angle: 0, t: 0 }];
  }

  let carry = 0;
  let walked = 0;
  const firstAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
  out.push({ ...pts[0], angle: firstAngle, t: 0 });

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = lengths?.[i - 1] ?? Math.hypot(dx, dy);
    if (segLen < 0.0001) continue;
    const limited = segLen / step > MAX_SEGMENT_DABS;
    let d = step - carry;
    const angle = limited || d <= segLen ? Math.atan2(dy, dx) : 0;
    const pa = a.pressure ?? 1;
    const pb = b.pressure ?? 1;

    // Spread extreme jumps over the whole segment, including its endpoint.
    for (let n = 1; n <= MAX_SEGMENT_DABS && (limited || d <= segLen); n++) {
      const f = limited ? n / MAX_SEGMENT_DABS : d / segLen;
      const point: ResampledPoint = {
        x: a.x + dx * f,
        y: a.y + dy * f,
        pressure: pa + (pb - pa) * f,
        angle,
        t: Math.min(1, (walked + (limited ? segLen * f : d)) / totalDist)
      };
      const time = interpolateElapsedMs(a, b, f);
      if (time !== undefined) point.elapsedMs = time;
      out.push(point);
      d += step;
    }
    carry = limited ? 0 : segLen - (d - step);
    walked += segLen;
  }

  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const lastDist = Math.hypot(last.x - out[out.length - 1].x, last.y - out[out.length - 1].y);
  if (lastDist > step * 0.2) {
    out.push({ ...last, angle: Math.atan2(last.y - prev.y, last.x - prev.x), t: 1 });
  }

  // Smooth centered tangent angles over a ±2 neighbor window for zero angle jitter
  if (out.length >= 3) {
    for (let i = 0; i < out.length; i++) {
      const pA = out[Math.max(0, i - 2)];
      const pB = out[Math.min(out.length - 1, i + 2)];
      if (Math.hypot(pB.x - pA.x, pB.y - pA.y) > 0.01) {
        out[i].angle = Math.atan2(pB.y - pA.y, pB.x - pA.x);
      }
    }
  }
  return out;
}
