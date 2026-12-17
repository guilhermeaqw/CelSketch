import type { Stroke } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';
import { visibleRuns, visualStroke } from './visualStroke';

type Transform = { x:number; y:number; rotation:number; scale:number };

// Only committed strokes are immutable. Never cache the growing draft.
const maxSpan = 16384;
const extents = new WeakMap<Stroke, {x:number;y:number;rx:number;ry:number;long:boolean}>();
export function committedBounds(stroke:Stroke) {
  const hit=extents.get(stroke);
  if(hit) return hit;
  let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity;
  for(const {x,y} of stroke.points){
    left=Math.min(x,left);right=Math.max(x,right);
    top=Math.min(y,top);bottom=Math.max(y,bottom);
  }
  // Test the same first-point distances as draft replay, using existing extrema.
  const first=stroke.points[0];
  const long=Math.max(right-first.x,first.x-left,bottom-first.y,first.y-top)>maxSpan;
  const box={x:(left+right)/2,y:(top+bottom)/2,rx:(right-left)/2,ry:(bottom-top)/2,long};
  extents.set(stroke,box);
  return box;
}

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

  function paint(ctx:CanvasRenderingContext2D, stroke:Stroke, tint?:string, knownLong?:boolean, live=false) {
    if (!(scale > 0) || !Number.isFinite(scale)) return;
    ctx.save();
    try {
      const freehand = stroke.tool === 'brush' || stroke.tool === 'pencil' || stroke.tool === 'eraser';
      // A long stroke created at extreme zoom-out can also stall replay
      // after zooming back in. Clip those runs without reducing detail.
      const first = stroke.points[0];
      if (!freehand || !first || (factor === 1 && !(knownLong ?? stroke.points.some(p =>
          Math.abs(p.x-first.x) > maxSpan || Math.abs(p.y-first.y) > maxSpan)))) {
        ctx.setTransform(matrix);
        renderStroke(ctx,stroke,tint,1,live);
        return;
      }
      const pad = 32 + scale*stroke.size*(stroke.pressureMapping?.stamp ? 8 : 3);
      const runs = visibleRuns(stroke.points,matrix,ctx.canvas.width,ctx.canvas.height,pad,factor);
      if (!runs.length) return;
      const proxy = visualStroke(stroke,factor);
      ctx.setTransform(raster);
      for (const points of runs) renderStroke(ctx,{...proxy,points},tint,1,live);
    } finally {
      ctx.restore();
    }
  }
  function paintCommitted(ctx:CanvasRenderingContext2D,stroke:Stroke,tint?:string){
    if(stroke.points.length && ['brush','pencil','eraser'].includes(stroke.tool)){
      const {x,y,rx,ry,long}=committedBounds(stroke);
      const {a,b,c,d,e,f}=matrix;
      const pad=32+scale*stroke.size*(stroke.pressureMapping?.stamp ? 8 : 3);
      const dx=Math.abs(a*x+c*y+e-ctx.canvas.width/2);
      const dy=Math.abs(b*x+d*y+f-ctx.canvas.height/2);
      if(dx>ctx.canvas.width/2+Math.abs(a)*rx+Math.abs(c)*ry+pad ||
         dy>ctx.canvas.height/2+Math.abs(b)*rx+Math.abs(d)*ry+pad) return;
      return paint(ctx,stroke,tint,long);
    }
    paint(ctx,stroke,tint);
  }
  function paintLive(ctx:CanvasRenderingContext2D, stroke:Stroke) {
    paint(ctx,stroke,undefined,undefined,true);
  }
  return { matrix, key, paint, paintCommitted, paintLive };
}
