import type { Stroke } from '../types/harmony';

// The scratch surface already contains the preceding dabs. Only restore the
// base under the newly stamped segment before compositing its opacity once.
export function clipDabAppend(ctx: CanvasRenderingContext2D, stroke: Stroke, previous: number) {
  if (previous < 2 || previous >= stroke.points.length) return false;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for (let i=previous-2;i<stroke.points.length;i++) {
    const {x,y}=stroke.points[i];
    left=Math.min(left,x);
    top=Math.min(top,y);
    right=Math.max(right,x);
    bottom=Math.max(bottom,y);
  }
  const pad=stroke.size*3+12;
  const x=Math.max(0,Math.floor((left-pad)/128)*128);
  const y=Math.max(0,Math.floor((top-pad)/128)*128);
  const w=Math.min(ctx.canvas.width,Math.ceil((right+pad)/128)*128)-x;
  const h=Math.min(ctx.canvas.height,Math.ceil((bottom+pad)/128)*128)-y;
  if (!(w>0 && h>0 && w*h<ctx.canvas.width*ctx.canvas.height/2)) return false;
  ctx.save();
  const area=new Path2D();
  area.rect(x,y,w,h);
  ctx.clip(area);
  return true;
}
