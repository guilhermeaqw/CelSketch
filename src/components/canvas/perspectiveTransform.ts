import type { Quad, TransformHandle } from './transformHelpers';

// Unit square to quad. Compute the homography once per preview, not per point.
export function quadCoefficients({ tl, tr, br, bl }: Quad) {
  const ax = tr.x - br.x, ay = tr.y - br.y;
  const bx = bl.x - br.x, by = bl.y - br.y;
  const dx = tl.x - tr.x + br.x - bl.x;
  const dy = tl.y - tr.y + br.y - bl.y;
  const det = ax * by - ay * bx;
  const g = (dx * by - dy * bx) / det;
  const h = (ax * dy - ay * dx) / det;
  // A pole inside the square means the quad folded over. Retain the
  // previous bilinear behavior there and for singular/extrapolated points.
  const valid = Number.isFinite(g + h) &&
    Math.min(1, 1 + g, 1 + h, 1 + g + h) > 1e-6 * Math.max(1, 1 + g, 1 + h, 1 + g + h);
  return { valid, g, h, dx, dy };
}

export function createQuadProjection(quad: Quad) {
  const { tl, tr, bl } = quad;
  const { valid, g, h, dx, dy } = quadCoefficients(quad);
  return (u: number, v: number) => {
    const w = 1 + g * u + h * v;
    if (valid && w > 1e-6) {
      const a = (1 + g) * u / w, b = (1 + h) * v / w;
      return {
        x: tl.x + a * (tr.x - tl.x) + b * (bl.x - tl.x),
        y: tl.y + a * (tr.y - tl.y) + b * (bl.y - tl.y)
      };
    }
    return {
      x: tl.x + u * (tr.x - tl.x) + v * (bl.x - tl.x) + u * v * dx,
      y: tl.y + u * (tr.y - tl.y) + v * (bl.y - tl.y) + u * v * dy
    };
  };
}

const corners = ['tl', 'tr', 'br', 'bl'] as const;
const sides = ['t', 'r', 'b', 'l'] as const;
type Handle = Exclude<TransformHandle, 'move' | 'rot'>;

export function nearestQuadHandle(pt: Quad['tl'], q: Quad, zoom: number) {
  let best = 12 / zoom;
  let hit: Handle | null = null;
  for (let i = 0; i < 4; i++) {
    const a = q[corners[i]], b = q[corners[(i + 1) % 4]];
    const distance = Math.hypot(pt.x - a.x, pt.y - a.y);
    if (distance < best) { best = distance; hit = corners[i]; }
    const mid = Math.hypot(pt.x - (a.x + b.x) / 2, pt.y - (a.y + b.y) / 2);
    if (mid < best) { best = mid; hit = sides[i]; }
  }
  // Keep the center pivot usable when the eight targets overlap at low zoom.
  const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
  const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
  return Math.hypot(pt.x - cx, pt.y - cy) < best ? null : hit;
}

export function sameQuad(a: Quad, b: Quad) {
  return corners.every(k => Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y) < 1e-7);
}

// Require consistent winding, including after an intentional flip. Reject needles
// by measuring each vertex's altitude above the adjacent edge in artwork units.
export function validQuad(q: Quad, winding = 0) {
  for (let i = 0; i < 4; i++) {
    const a = q[corners[i]], b = q[corners[(i+1)%4]], c = q[corners[(i+2)%4]];
    const x = b.x - a.x, y = b.y - a.y;
    const cross = x * (c.y - b.y) - y * (c.x - b.x);
    winding ||= Math.sign(cross);
    if (!Number.isFinite(cross) || cross * winding <= 0.01 * Math.max(Math.hypot(x,y), Math.hypot(c.x-b.x,c.y-b.y))) return false;
  }
  return quadCoefficients(q).valid;
}

export function dragPerspective(start: Quad, handle: Handle, dx: number, dy: number, axisLock: boolean, symmetric: boolean) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return start;
  if (axisLock) {
    if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
    else dx = 0;
  }
  const { tl, tr, bl } = start;
  const winding = Math.sign((tr.x-tl.x)*(bl.y-tl.y) - (tr.y-tl.y)*(bl.x-tl.x));
  const side = sides.findIndex(k => k === handle);
  const index = side >= 0 ? side : corners.findIndex(k => k === handle);
  const at = (fraction: number) => {
    const q = { ...start };
    const move = (i: number, amount: number) => {
      const key = corners[i % 4], p = start[key];
      q[key] = { x: p.x + dx * amount, y: p.y + dy * amount };
    };
    for (let i = index; i <= index + Number(side >= 0); i++) {
      move(i, fraction);
      if (symmetric) move(i + 2, -fraction);
    }
    return q;
  };
  const next = at(1);
  if (validQuad(next, winding)) return next;
  // Stop at the fold boundary even for a single large pointer jump.
  let lo = 0, hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (validQuad(at(mid), winding)) lo = mid;
    else hi = mid;
  }
  return at(lo);
}
