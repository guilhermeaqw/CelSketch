import type { Point } from '../types/harmony';

// Distance resampling interpolates along the polyline. Reject only when
// every endpoint lies beyond the same edge, including the full filter halo.
export function outsideSmudge(ctx: CanvasRenderingContext2D, points: Point[], size: number, soft: boolean) {
  if (points.length < 2) return !soft;
  const { a, b, c, d, e, f } = ctx.getTransform();
  const scale = Math.sqrt(Math.abs(a*d - b*c));
  // Match the maximum footprint in smudgeRegion, plus a pixel for rounding.
  const radius = Math.max(1, Math.min(256, size * scale * (soft ? .6 : .625)));
  const halo = soft ? Math.ceil(3 * Math.max(.65, Math.min(24, radius * .32))) : 0;
  const pad = radius + halo + 3;
  const right = ctx.canvas.width + pad, bottom = ctx.canvas.height + pad;
  let common = 15;
  for (const p of points) {
    const x = a*p.x + c*p.y + e, y = b*p.x + d*p.y + f;
    common &= (x < -pad ? 1 : x > right ? 2 : 0) | (y < -pad ? 4 : y > bottom ? 8 : 0);
    if (!common) return false;
  }
  return true;
}
