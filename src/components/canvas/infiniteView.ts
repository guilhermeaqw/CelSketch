import { previewTargets } from '../../utils/variableRibbon.ts';
import { strokeBlocks, blockSize, type Block } from '../../utils/strokeBlocks.ts';
import type { Stroke } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';
import { visibleRuns, visualStroke } from './visualStroke';

type Transform = { x:number; y:number; rotation:number; scale:number };

// Only committed strokes are immutable. Never cache the growing draft.
const maxSpan = 16384;
// Keep only the last reduced scale per immutable stroke. Clipped runs
// depend on the viewport and must never enter this cache.
let cachedPoints = 0;
const pointBudget = 32768;
let reduced = new WeakMap<Stroke, {factor:number; proxy:Stroke}>();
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
export function viewportLayer(view:DOMMatrix,width:number,height:number,k:Transform, analysis=false) {
  const matrix = view.translate(width/2+k.x,height/2+k.y)
    .rotate(k.rotation).scale(k.scale).translate(-width/2,-height/2);
  const {a,b,c,d,e,f}=matrix;
  const key = ':'+[a,b,c,d,e,f].join(',');
  const aa=Math.abs(a), ab=Math.abs(b), ac=Math.abs(c), ad=Math.abs(d);
  // The renderer spaces dabs in input units. Below 20%, use two input
  // units per backing pixel and cancel that scale in the draw transform.
  const scale = Math.max(Math.hypot(a,b), Math.hypot(c,d));
  const factor = analysis ? Math.min(1, scale) : scale < .2 ? scale*2 : 1;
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
  function paintStored(ctx:CanvasRenderingContext2D,stroke:Stroke,tint?:string){
    if(stroke.points.length && (stroke.tool==='brush' || stroke.tool==='pencil' || stroke.tool==='eraser')){
      const {x,y,rx,ry,long}=committedBounds(stroke);
      const pad=32+scale*stroke.size*(stroke.pressureMapping?.stamp ? 8 : 3);
      const {width,height}=ctx.canvas;
      const dx=Math.abs(a*x+c*y+e-width/2);
      const dy=Math.abs(b*x+d*y+f-height/2);
      const sx=aa*rx+ac*ry, sy=ab*rx+ad*ry;
      if(dx>width/2+sx+pad || dy>height/2+sy+pad) return;
      // Inside the padded viewport, visibleRuns only scales and filters
      // points in layer axes. Panning at the same scale preserves both.
      if(factor>0 && factor<1 && dx+sx<width/2+pad && dy+sy<height/2+pad){
        let entry=reduced.get(stroke);
        if(entry?.factor!==factor){
          const runs=visibleRuns(stroke.points,matrix,width,height,pad,factor);
          if(runs.length!==1) return paint(ctx,stroke,tint,long);
          const proxy=visualStroke(stroke,factor);
          proxy.points=runs[0];
          entry={factor,proxy};
          // Bound retained geometry even when undo history keeps strokes alive.
          if (!stroke.clipPolys?.length && proxy.points.length <= pointBudget) {
            if (cachedPoints + proxy.points.length > pointBudget) {
              reduced = new WeakMap();
              cachedPoints = 0;
            }
            cachedPoints += proxy.points.length;
            reduced.set(stroke,entry);
          }
        }
        ctx.save();
        try {
          ctx.setTransform(raster);
          renderStroke(ctx,entry.proxy,tint,1,false);
        } finally {
          ctx.restore();
        }
        return;
      }
      return paint(ctx,stroke,tint,long);
    }
    paint(ctx,stroke,tint);
  }
  function paintCommitted(ctx:CanvasRenderingContext2D,stroke:Stroke,tint?:string){
    if(scale>=1 || (stroke.points.length<128 && (stroke.minSizeRatio??0)<.99) || analysis || previewTargets.has(ctx))
      return paintStored(ctx,stroke,tint);
    previewTargets.add(ctx);
    try { paintStored(ctx,stroke,tint); } finally { previewTargets.delete(ctx); }
  }
  function paintLive(ctx:CanvasRenderingContext2D, stroke:Stroke) {
    paint(ctx,stroke,undefined,undefined,true);
  }
  function offscreenBlocks(strokes:Stroke[],width:number,height:number) {
    if(strokes.length<128) return;
    const index=strokeBlocks(strokes);
    return (i:number)=>{
      if(i%blockSize || i+blockSize>strokes.length) return 0;
      const slot=i/blockSize;
      if(index[slot]===undefined) index[slot]=measureBlock(strokes,i);
      const box=index[slot];
      if(!box) return 0;
      const pad=33+scale*box.margin;
      const dx=Math.abs(a*box.x+c*box.y+e-width/2);
      const dy=Math.abs(b*box.x+d*box.y+f-height/2);
      return dx>width/2+aa*box.rx+ac*box.ry+pad ||
        dy>height/2+ab*box.rx+ad*box.ry+pad ? blockSize : 0;
    };
  }
  return { matrix, key, paint, paintCommitted, paintLive, offscreenBlocks };
}

function measureBlock(strokes:Stroke[],start:number):Block|null {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,margin=0;
  for(let i=start;i<start+blockSize;i++){
    const stroke=strokes[i];
    if(!stroke.points.length ||
       (stroke.tool!=='brush' && stroke.tool!=='pencil' && stroke.tool!=='eraser')) return null;
    const {x,y,rx,ry}=committedBounds(stroke);
    left=Math.min(left,x-rx);right=Math.max(right,x+rx);
    top=Math.min(top,y-ry);bottom=Math.max(bottom,y+ry);
    margin=Math.max(margin,stroke.size*(stroke.pressureMapping?.stamp?8:3));
  }
  return {x:(left+right)/2,y:(top+bottom)/2,rx:(right-left)/2,ry:(bottom-top)/2,margin};
}
