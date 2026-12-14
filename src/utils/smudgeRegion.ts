import type { Point } from '../types/harmony';

// Avoid a GPU copy of the entire layer on each pickup. Read the affected
// rectangle once and keep the feedback loop on two CPU-backed surfaces.
let surface: CanvasRenderingContext2D | null = null;
let pickup: CanvasRenderingContext2D | null = null;
let mask: CanvasRenderingContext2D | null = null;
function buffer(previous:CanvasRenderingContext2D|null,w:number,h:number){
  const ctx=previous ?? document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  if(!ctx)return null;
  if(ctx.canvas.width!==w)ctx.canvas.width=w;
  if(ctx.canvas.height!==h)ctx.canvas.height=h;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.globalAlpha=1;
  ctx.globalCompositeOperation='source-over';
  ctx.clearRect(0,0,w,h);
  return ctx;
}

export function smudgeRegion(ctx:CanvasRenderingContext2D,points:Point[],diameter:number,tip:HTMLCanvasElement){
  if(!points.length || !ctx.getTransform().isIdentity)return null;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const p of points){
    left=Math.min(left,p.x); top=Math.min(top,p.y);
    right=Math.max(right,p.x); bottom=Math.max(bottom,p.y);
  }
  const pad=diameter/2+2;
  const x=Math.max(0,Math.floor(left-pad)), y=Math.max(0,Math.floor(top-pad));
  const w=Math.min(ctx.canvas.width,Math.ceil(right+pad))-x;
  const h=Math.min(ctx.canvas.height,Math.ceil(bottom+pad))-y;
  if(!(w>0 && h>0 && w*h<=4096*2160))return null;
  surface=buffer(surface,w,h);
  pickup=buffer(pickup,diameter,diameter);
  if(!mask || mask.canvas.width!==diameter){
    mask=buffer(mask,diameter,diameter);
    mask?.drawImage(tip,0,0,diameter,diameter);
  }
  if(!surface || !pickup || !mask)return null;
  const region=surface;
  region.drawImage(ctx.canvas,x,y,w,h,0,0,w,h);
  region.globalCompositeOperation=ctx.globalCompositeOperation;
  return {x,y,region,pickup,mask:mask.canvas,commit(){
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,w,h);
    ctx.clip();
    ctx.globalCompositeOperation='copy';
    ctx.globalAlpha=1;
    ctx.drawImage(region.canvas,x,y);
    ctx.restore();
  }};
}
