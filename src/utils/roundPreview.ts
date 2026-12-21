import type { Stroke } from '../types/harmony';
import { previewTargets } from './variableRibbon.ts';

// Native stage caches are distinct from exports and scaled previews.
const nativeTargets=new WeakSet<CanvasRenderingContext2D>();
export function nativeInk(ctx:CanvasRenderingContext2D, stroke:Stroke,
  paint:(ctx:CanvasRenderingContext2D,stroke:Stroke)=>void) {
  if (stroke.tool!=='brush' || stroke.preset!=='sai_pen' || !stroke.smoothEdges ||
      stroke.pressureMapping || !stroke.points || stroke.points.length<32 || stroke.opacity!==1 ||
      stroke.alphaLock || stroke.clipPolys?.length || typeof Path2D==='undefined') return paint(ctx,stroke);
  nativeTargets.add(ctx);
  try { paint(ctx,stroke); } finally { nativeTargets.delete(ctx); }
}

// A constant-radius envelope is a round polyline. Compositing it once
// preserves opacity at crossings without allocating a full ink surface.
export function roundPreview(ctx: CanvasRenderingContext2D, stroke: Stroke,
  points: readonly {x:number;y:number;pressure?:number}[], color: string, opacity: number,
  radius?:(pressure:number,index:number,total:number)=>number) {
  if (!stroke.smoothEdges || points.length < 32 || stroke.tool !== 'brush' ||
      (stroke.preset || 'sai_pen') !== 'sai_pen') return false;
  let r=Math.fround(Math.max(.4,stroke.size/2));
  if (nativeTargets.has(ctx) && radius) {
    // Compare the very same Float32 radii used for capsule geometry.
    r=Math.fround(radius(points[0].pressure??1,0,points.length));
    if (!Number.isFinite(r) || r<=0) return false;
    for (let i=1;i<points.length;i++)
      if (Math.fround(radius(points[i].pressure??1,i,points.length))!==r) return false;
  } else if ((stroke.minSizeRatio ?? 0)<.99 || !previewTargets.has(ctx)) return false;
  const path = new Path2D();
  let moved=false;
  let last = points[0];
  path.moveTo(last.x,last.y);
  for (let i=1; i<points.length; i++) {
    const p=points[i];
    if (i+1<points.length && Math.hypot(p.x-last.x,p.y-last.y)<.35) continue;
    moved ||= last.x!==p.x || last.y!==p.y;
    path.lineTo(p.x,p.y);
    last=p;
  }
  if (!moved) return false;
  ctx.save();
  try {
    ctx.lineWidth=2*r;
    ctx.lineCap=ctx.lineJoin='round';
    ctx.strokeStyle=color;
    ctx.globalAlpha=opacity;
    ctx.stroke(path);
  } finally { ctx.restore(); }
  return true;
}
