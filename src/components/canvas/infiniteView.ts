import type { Stroke } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';
import { visibleRuns, visualStroke } from './visualStroke';

type Transform = { x:number; y:number; rotation:number; scale:number };

// Rasterize each stroke once in viewport coordinates, before alpha masks,
// clipping groups and layer effects are combined in screen space.
export function viewportLayer(view:DOMMatrix,width:number,height:number,k:Transform) {
  const matrix = view.translate(width/2+k.x,height/2+k.y)
    .rotate(k.rotation).scale(k.scale).translate(-width/2,-height/2);
  const key = ':'+[matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f].join(',');
  // The renderer spaces dabs in input units. Below 20%, use two input
  // units per backing pixel and cancel that scale in the draw transform.
  const scale = Math.max(Math.hypot(matrix.a,matrix.b), Math.hypot(matrix.c,matrix.d));
  const factor = scale < .2 ? scale*2 : 1;
  const raster = factor > 0 && factor < 1 ? matrix.scale(1/factor) : matrix;

  function paint(ctx:CanvasRenderingContext2D, stroke:Stroke, tint?:string) {
    if (!(scale > 0) || !Number.isFinite(scale)) return;
    ctx.save();
    try {
      const freehand = stroke.tool === 'brush' || stroke.tool === 'pencil' || stroke.tool === 'eraser';
      // A long stroke created at extreme zoom-out can also stall replay
      // after zooming back in. Clip those runs without reducing detail.
      const first = stroke.points[0];
      if (!freehand || !first || (factor === 1 && !stroke.points.some(p =>
          Math.abs(p.x-first.x) > 16384 || Math.abs(p.y-first.y) > 16384))) {
        ctx.setTransform(matrix);
        renderStroke(ctx,stroke,tint,1);
        return;
      }
      const pad = 32 + scale*stroke.size*(stroke.pressureMapping?.stamp ? 8 : 3);
      const runs = visibleRuns(stroke.points,matrix,ctx.canvas.width,ctx.canvas.height,pad,factor);
      if (!runs.length) return;
      const proxy = visualStroke(stroke,factor);
      ctx.setTransform(raster);
      for (const points of runs) renderStroke(ctx,{...proxy,points},tint,1);
    } finally {
      ctx.restore();
    }
  }
  return { matrix, key, paint };
}
