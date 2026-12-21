import type { Point,Stroke } from '../types/harmony';
import { createLiveDabState } from './dabSpacing';
import { hasStartHook } from './liveHoldback';
import { canRenderLiveIncremental, liveIncrementalUsesScratch, renderLiveStrokeIncremental } from './liveBrush';

type Session={
  key:string; previous:Point; count:number; state:ReturnType<typeof createLiveDabState>;
  points:Point[]; canvas:HTMLCanvasElement; mapping:Stroke['pressureMapping'];
};
// The cursor follows immutable input, retaining just the join and new dabs.
// A different view or interrupted draft must rebuild against the current base.
const active=new WeakMap<Point[],Session>();
export function discardViewportDabs(stroke:Stroke){active.delete(stroke.points);}

export function viewportDabs(ctx:CanvasRenderingContext2D, stroke:Stroke,
  view:{matrix:DOMMatrix;key:string}, base:()=>HTMLCanvasElement|null,revision:string){
  const raw=stroke.points;
  if(raw.length<6 || stroke.clipPolys?.length || !canRenderLiveIncremental(stroke) ||
      liveIncrementalUsesScratch(stroke))return false;
  const m=view.matrix, scale=Math.hypot(m.a,m.b);
  if(!(scale>0 && scale<=2))return false;
  const factor=scale<.2 ? scale*2 : 1;
  const matrix=factor===1 ? m : m.scale(1/factor);
  const canvas=ctx.canvas;
  const key=[revision,view.key,canvas.width,canvas.height,stroke.id,stroke.tool,stroke.preset,stroke.color,
    stroke.opacity,stroke.alphaLock,stroke.size,stroke.minSizeRatio].join('/');
  let s=active.get(raw);
  if(!s || s.canvas!==canvas || s.key!==key || s.mapping!==stroke.pressureMapping ||
      s.count>raw.length || raw[s.count-1]!==s.previous){
    const start=hasStartHook(raw)?1:0;
    s={key,canvas,mapping:stroke.pressureMapping,previous:raw[start],count:start,
      state:createLiveDabState(),points:[]};
    active.set(raw,s);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const image=base();
    if(image)ctx.drawImage(image,0,0);
  }
  const pts=s.points;
  for(;s.count<raw.length;s.count++){
    const p=raw[s.count], a=pts[pts.length-1];
    const x=p.x*factor,y=p.y*factor;
    // Match visibleRuns' subpixel spacing. Wait for the next sample before
    // accepting a possible lift-off hook.
    if(a && s.count===raw.length-1 && Math.hypot(x-a.x,y-a.y)<3.5)break;
    if(a && factor<1 && Math.abs((p.pressure??1)-(a.pressure??1))<=.05 &&
        Math.abs(x-a.x)<.5 && Math.abs(y-a.y)<.5) continue;
    pts.push(factor===1?p:{...p,x,y});
  }
  s.previous=raw[s.count-1];
  if(pts.length>1){
    ctx.save();
    try{
      ctx.setTransform(matrix);
      renderLiveStrokeIncremental(ctx,{...stroke,size:stroke.size*factor,points:pts},s.state,false);
    }finally{ctx.restore();}
    if(s.state.started){
      const last=pts[pts.length-1];
      pts.length=1;
      pts[0]=last;
      s.state.lastPtIdx=0;
    }
  }
  return true;
}
