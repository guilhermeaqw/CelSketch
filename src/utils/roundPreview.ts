import type { Stroke } from '../types/harmony';
import { previewTargets } from './variableRibbon.ts';

// A constant-radius envelope is a round polyline. Compositing it once
// preserves opacity at crossings without allocating a full ink surface.
export function roundPreview(ctx: CanvasRenderingContext2D, stroke: Stroke,
  points: readonly {x:number;y:number}[], color: string, opacity: number) {
  if (!stroke.smoothEdges || (stroke.minSizeRatio ?? 0) < .99 || points.length < 32 ||
      stroke.tool !== 'brush' || (stroke.preset || 'sai_pen') !== 'sai_pen' ||
      !previewTargets.has(ctx)) return false;
  const path = new Path2D();
  let last = points[0];
  path.moveTo(last.x,last.y);
  for (let i=1; i<points.length; i++) {
    const p=points[i];
    if (i+1<points.length && Math.hypot(p.x-last.x,p.y-last.y)<.35) continue;
    path.lineTo(p.x,p.y);
    last=p;
  }
  ctx.save();
  try {
    ctx.lineWidth=2*Math.fround(Math.max(.4,stroke.size/2));
    ctx.lineCap=ctx.lineJoin='round';
    ctx.strokeStyle=color;
    ctx.globalAlpha=opacity;
    ctx.stroke(path);
  } finally { ctx.restore(); }
  return true;
}
