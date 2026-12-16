import type { Point } from '../types/harmony';

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [0, 0, 0];
}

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
  if (spaced.length < 3) return spaced;

  // Gentle micro-smoothing (1-2 passes max) preserving endpoints and sharp intentional corners
  const rawPasses = strength > 50 ? 2 : 1;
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
  let p0 = pts[0];

  for (let i = 1; i < pts.length - 1; i++) {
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
  }
  return result;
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
  let totalDist = 0;
  for (let i = 1; i < pts.length; i++) {
    totalDist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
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
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.0001) continue;
    const angle = Math.atan2(dy, dx);
    const pa = a.pressure ?? 1;
    const pb = b.pressure ?? 1;

    // Spread extreme jumps over the whole segment, including its endpoint.
    const limited = segLen / step > MAX_SEGMENT_DABS;
    let d = step - carry;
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

/**
 * Deterministic hash for procedural brush grain (zero flicker across re-renders)
 */
export function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Smooth 2D value noise for organic pencil/watercolor paper-tooth grain (zero blocky 2x2 squares!)
 */
function smoothNoise2d(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi);
  const b = hash2d(xi + 1, yi);
  const c = hash2d(xi, yi + 1);
  const d = hash2d(xi + 1, yi + 1);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
}

/**
 * Cached procedural tinted brush tip canvases (Graphite Grain, 2B Pencil, Bristle Tufts, True Gaussian Soft, Organic Watercolor)
 */
const tipCache = new Map<string, HTMLCanvasElement>();

export function getProceduralTip(kind: 'graphite' | 'pencil' | 'bristle' | 'soft' | 'water', color: string): HTMLCanvasElement {
  const key = `${kind}:${color}`;
  const cached = tipCache.get(key);
  if (cached) return cached;

  if (tipCache.size > 180) {
    const firstKey = tipCache.keys().next().value;
    if (firstKey) tipCache.delete(firstKey);
  }

  const S = kind === 'graphite' || kind === 'pencil' || kind === 'water' ? 96 : 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const half = S / 2;
  const [cr, cg, cb] = hexToRgbTuple(color);

  if (kind === 'soft') {
    // True Gaussian bell-curve falloff using same-RGB zero-alpha outer stop (ZERO gray halo on light colors!)
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0, `rgba(${cr},${cg},${cb},1)`);
    g.addColorStop(0.22, `rgba(${cr},${cg},${cb},0.82)`);
    g.addColorStop(0.48, `rgba(${cr},${cg},${cb},0.42)`);
    g.addColorStop(0.74, `rgba(${cr},${cg},${cb},0.13)`);
    g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'water') {
    // Organic feathered wet watercolor dab (ZERO hard wireframe rings, ZERO stacked-coin caterpillar!)
    const imgData = ctx.createImageData(S, S);
    const data = imgData.data;
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const dx = (px - half) / half;
        const dy = (py - half) / half;
        const r = Math.hypot(dx, dy);
        if (r >= 0.98) continue;
        // Organic edge wobble + subtle cold-press paper granulation
        const edgeWarp = (smoothNoise2d(px * 0.08 + 3.1, py * 0.08 + 7.4) - 0.5) * 0.16;
        const nr = Math.min(1, Math.max(0, r + edgeWarp));
        if (nr >= 0.96) continue;
        // Soft smoothstep fade at outer edge + subtle pigment texture inside
        const edgeFade = 1 - Math.pow(nr / 0.96, 2.4);
        const paper = 0.78 + 0.22 * smoothNoise2d(px * 0.24, py * 0.24);
        const alpha = Math.max(0, Math.min(1, edgeFade * paper * 0.72));
        const idx = (py * S + px) * 4;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } else if (kind === 'bristle') {
    // Organic painterly multi-bristle tuft (tapered soft fibers, zero hard blocky stamps)
    ctx.fillStyle = color;
    for (let i = 0; i < 24; i++) {
      const a = hash2d(i, 1.7) * Math.PI * 2;
      const dist = Math.sqrt(hash2d(i, 3.1)) * (half * 0.72);
      const bx = half + Math.cos(a) * dist;
      const by = half + Math.sin(a) * dist;
      const rx = 2.8 + hash2d(i, 5.3) * 4.8;
      const ry = 1.4 + hash2d(i, 7.9) * 2.6;
      const radialAtten = 1 - (dist / half) * 0.45;
      ctx.globalAlpha = (0.28 + hash2d(i, 9.2) * 0.52) * radialAtten;
      ctx.beginPath();
      ctx.ellipse(bx, by, rx, ry, (hash2d(i, 11.4) - 0.5) * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // High-res 96x96 authentic 2B Pencil / Graphite tip: crisp fine paper-tooth grain (distinct dry-media texture, ZERO blocky 2x2 confetti!)
    const imgData = ctx.createImageData(S, S);
    const data = imgData.data;
    const isGraphite = kind === 'graphite';
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const dx = (px - half) / half;
        const dy = (py - half) / half;
        const r = Math.hypot(dx, dy);
        if (r >= 0.96) continue;
        // Organic toothy edge + crisp graphite paper grain
        const edgeWobble = (smoothNoise2d(px * 0.14 + 2.1, py * 0.14 + 8.3) - 0.5) * 0.14;
        const nr = Math.min(1, Math.max(0, r + edgeWobble));
        if (nr >= 0.94) continue;
        const core = Math.pow(Math.max(0, 1 - nr / 0.94), isGraphite ? 0.85 : 0.72);
        const toothMed = smoothNoise2d(px * 0.42 + 1.3, py * 0.42 + 5.7);
        const toothFine = hash2d(px * 0.95 + 11.1, py * 0.95 + 3.9);
        const tooth = toothMed * 0.52 + toothFine * 0.48;
        const threshold = isGraphite ? 0.44 : 0.36;
        const grain = Math.max(0, (tooth - threshold) / (1 - threshold));
        // Strong visible paper tooth throughout, slightly denser in the center lead core
        const alpha = Math.max(0, Math.min(1, core * (0.18 + 0.95 * grain) + core * core * 0.22));
        const idx = (py * S + px) * 4;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  tipCache.set(key, c);
  return c;
}

/**
 * Cached crisp aliased pixel-circle stamps for Binary Pen (uniform width at all angles, round pixel tips!)
 */
const binaryCircleCache = new Map<string, HTMLCanvasElement>();

export function getBinaryCircleStamp(diameter: number, color: string): HTMLCanvasElement {
  const sz = Math.max(1, Math.min(256, Math.round(diameter)));
  const key = `${sz}:${color}`;
  const hit = binaryCircleCache.get(key);
  if (hit) return hit;

  if (binaryCircleCache.size > 200) {
    const first = binaryCircleCache.keys().next().value;
    if (first) binaryCircleCache.delete(first);
  }

  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  const [cr, cg, cb] = hexToRgbTuple(color);
  const img = ctx.createImageData(sz, sz);
  const data = img.data;
  const center = (sz - 1) / 2;
  const radSq = (sz / 2) * (sz / 2);

  for (let y = 0; y < sz; y++) {
    const dy = y - center;
    for (let x = 0; x < sz; x++) {
      const dx = x - center;
      if (dx * dx + dy * dy <= radSq + 0.01) {
        const idx = (y * sz + x) * 4;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  binaryCircleCache.set(key, c);
  return c;
}

/**
 * Draw the exact convex-hull capsule of two circles (c0, r0) and (c1, r1).
 * Guaranteed 100% C1-tangent-continuous, ZERO concave notches, ZERO pinched bulbs, ZERO hairpin bowties!
 */
export function fillTwoCircleCapsule(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number,
  batch = false
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = Math.hypot(dx, dy);

  if (d <= 0.001 || d + r1 <= r0) {
    if (!batch) ctx.beginPath();
    ctx.moveTo(x0+r0,y0);
    ctx.arc(x0, y0, r0, 0, Math.PI * 2);
    if (!batch) ctx.fill();
    return;
  }
  if (d + r0 <= r1) {
    if (!batch) ctx.beginPath();
    ctx.moveTo(x1+r1,y1);
    ctx.arc(x1, y1, r1, 0, Math.PI * 2);
    if (!batch) ctx.fill();
    return;
  }

  const alpha = Math.atan2(dy, dx);
  const cosPhi = Math.max(-0.9999, Math.min(0.9999, (r0 - r1) / d));
  const phi = Math.acos(cosPhi);

  // In Y-down Canvas 2D: clockwise (false) from (alpha+phi) to (alpha-phi) sweeps outward around c0,
  // and clockwise (false) from (alpha-phi) to (alpha+phi) sweeps outward around c1!
  if (!batch) ctx.beginPath();
  ctx.moveTo(x0+r0*Math.cos(alpha+phi),y0+r0*Math.sin(alpha+phi));
  ctx.arc(x0, y0, r0, alpha + phi, alpha - phi, false);
  ctx.arc(x1, y1, r1, alpha - phi, alpha + phi, false);
  ctx.closePath();
  if (!batch) ctx.fill();
}

/**
 * Render an ultra-clean variable-width stroke using Exact Circle-Envelope Capsules.
 * Eliminates EVERY ribbon artifact: zero concave end-notches, zero hairpin bowties/bevels,
 * zero pinched bulb tips, and C1-smooth round or needle-sharp tips at any pressure!
 * Note: For strokes with `opacity < 1`, callers should render into a scratch canvas at alpha=1
 * and composite once so overlapping segment capsules never darken!
 */
export function renderVariableWidthRibbon(
  ctx: CanvasRenderingContext2D,
  rawPts: Point[],
  calcRadius: (p: number, idx: number, total: number) => number,
  chiselAngleRad?: number, batch = false
) {
  if (rawPts.length === 0) return;

  // Deduplicate near-identical consecutive points so micro-clusters never create artifacts
  // Most input already meets the spacing requirement. Copy only on the first skip.
  let pts = rawPts;
  for (let i = 1; i < rawPts.length; i++) {
    const prev = pts === rawPts ? rawPts[i - 1] : pts[pts.length - 1];
    const point = rawPts[i];
    if (i !== rawPts.length - 1 && Math.hypot(point.x - prev.x, point.y - prev.y) < 0.35) {
      if (pts === rawPts) pts = rawPts.slice(0, i);
    } else if (pts !== rawPts) {
      pts.push(point);
    }
  }

  if (pts.length === 1) {
    const r = calcRadius(pts[0].pressure ?? 1, 0, 1);
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (chiselAngleRad !== undefined) {
    // Fixed-angle calligraphy chisel ribbon
    const nx = Math.cos(chiselAngleRad);
    const ny = Math.sin(chiselAngleRad);
    const leftSide: { x: number; y: number }[] = [];
    const rightSide: { x: number; y: number }[] = [];
    for (let i = 0; i < pts.length; i++) {
      const r = calcRadius(pts[i].pressure ?? 1, i, pts.length);
      leftSide.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
      rightSide.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
    }
    ctx.beginPath();
    ctx.moveTo(leftSide[0].x, leftSide[0].y);
    for (let i = 1; i < leftSide.length; i++) ctx.lineTo(leftSide[i].x, leftSide[i].y);
    for (let i = rightSide.length - 1; i >= 0; i--) ctx.lineTo(rightSide[i].x, rightSide[i].y);
    ctx.closePath();
    ctx.fill();
    return;
  }

  // Compute radii along the stroke and render exact C1-smooth convex 2-circle capsules
  const n = pts.length;
  // Keep Float32 precision without allocating a radius buffer for each preview.
  let radius = Math.fround(calcRadius(pts[0].pressure ?? 1, 0, n));
  if (batch) ctx.beginPath();
  for (let i = 1; i < n; i++) {
    const next = Math.fround(calcRadius(pts[i].pressure ?? 1, i, n));
    fillTwoCircleCapsule(ctx, pts[i - 1].x, pts[i - 1].y, radius, pts[i].x, pts[i].y, next, batch);
    radius = next;
  }
  if (batch) ctx.fill();
}
