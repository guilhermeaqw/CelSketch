import type { Point, Stroke } from '../../types/harmony';
import { interpolateElapsedMs } from '../../utils/brushGeometry';

// Work in layer axes so a rotated or reflected viewport also rotates the nib.
// Only the clipping test uses screen axes. Interpolate at the two edges rather
// than clamping endpoints, which would draw false lines along the viewport.
export function visibleRuns(
  points: Point[], m: DOMMatrix, width: number, height: number, pad: number, factor: number
): Point[][] {
  const runs: Point[][] = [];
  if (!points.length) return runs;
  let run: Point[] = [];
  const scaled = (p: Point): Point => factor === 1 ? p : { ...p, x:p.x*factor, y:p.y*factor };
  const edge = (a: Point, b: Point, t: number): Point => ({
    x: (a.x + (b.x-a.x)*t)*factor,
    y: (a.y + (b.y-a.y)*t)*factor,
    pressure: (a.pressure ?? 1)*(1-t) + (b.pressure ?? 1)*t,
    elapsedMs: interpolateElapsedMs(a,b,t)
  });
  const inside = (x: number, y: number) =>
    x >= -pad && y >= -pad && x <= width+pad && y <= height+pad;
  // Read native DOMMatrix getters once per run scan.
  const {a:xx, c:xy, e:tx, b:yx, d:yy, f:ty} = m;
  let a = points[0];
  let x = xx*a.x + xy*a.y + tx;
  let y = yx*a.x + yy*a.y + ty;
  if (inside(x,y)) run.push(scaled(a));
  for (let i=1; i<points.length; i++) {
    const b = points[i];
    const bx = xx*b.x + xy*b.y + tx;
    const by = yx*b.x + yy*b.y + ty;
    const endInside = inside(bx,by);
    if (!run.length || !endInside) {
      const dx = bx-x, dy = by-y;
      const tx0 = dx ? (-pad-x)/dx : -Infinity;
      const tx1 = dx ? (width+pad-x)/dx : Infinity;
      const ty0 = dy ? (-pad-y)/dy : -Infinity;
      const ty1 = dy ? (height+pad-y)/dy : Infinity;
      const start = Math.max(0, Math.min(tx0,tx1), Math.min(ty0,ty1));
      const end = Math.min(1, Math.max(tx0,tx1), Math.max(ty0,ty1));
      if (start <= end && (dx || (x >= -pad && x <= width+pad)) &&
          (dy || (y >= -pad && y <= height+pad))) {
        if (!run.length) run.push(edge(a,b,start));
        if (!endInside) run.push(edge(a,b,end));
      }
      if (!endInside && run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (endInside) {
      const last = run[run.length-1];
      // Keep endpoints and pressure changes, discard subpixel tablet jitter.
      if (!last || factor === 1 || i === points.length-1 ||
          Math.abs((last.pressure ?? 1)-(b.pressure ?? 1)) > .05 ||
          Math.abs(last.x-b.x*factor) >= .5 || Math.abs(last.y-b.y*factor) >= .5) {
        run.push(scaled(b));
      }
    }
    a=b; x=bx; y=by;
  }
  if (run.length) runs.push(run);
  return runs;
}

export function visualStroke(stroke: Stroke, factor: number): Stroke {
  if (factor === 1) return stroke;
  return {
    ...stroke,
    size: stroke.size*factor,
    mirroredStampWidth: stroke.mirroredStampWidth === undefined ? undefined : stroke.mirroredStampWidth*factor,
    clipPolys: stroke.clipPolys?.map(poly => poly.map(p => ({...p,x:p.x*factor,y:p.y*factor})))
  };
}
