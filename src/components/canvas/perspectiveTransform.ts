import type { Quad } from './transformHelpers';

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
