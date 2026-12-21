import type { Point,Stroke } from '../types/harmony';
import { createLiveDabState } from './dabSpacing';
import { trimEndpointHooks } from './brushGeometry';
import { hasStartHook } from './liveHoldback';
import { canRenderLiveIncremental, liveIncrementalUsesScratch, renderLiveStrokeIncremental } from './liveBrush';

function hasEndHook(raw:Point[]){
  const tail=trimEndpointHooks(raw.slice(-4));
  return tail[tail.length-1]!==raw[raw.length-1];
}

type Session={
  key:string; previous:Point; count:number; state:ReturnType<typeof createLiveDabState>;
  points:Point[]; raw:WeakRef<Point[]>; mapping:Stroke['pressureMapping'];
};
// The cursor follows immutable input, retaining just the join and new dabs.
// A different view or interrupted draft must rebuild against the current base.
const active=new WeakMap<HTMLCanvasElement,Session>();
export function discardViewportDabs(canvas:HTMLCanvasElement){active.delete(canvas);}

export function viewportDabs(ctx:CanvasRenderingContext2D, stroke:Stroke,
  view:{matrix:DOMMatrix;key:string}, base:()=>HTMLCanvasElement|null,revision:string, seal=false){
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
  let s=active.get(canvas);
  if(seal){
    // Below 20% the viewport resamples the input before endpoint trimming.
    // Replay that case until its terminal sample is known to match.
    if(!s || factor!==1 || raw.length-s.count>128)return false;
    active.delete(canvas);
  }
  if(!s || s.raw.deref()!==raw || s.key!==key || s.mapping!==stroke.pressureMapping ||
      s.count>raw.length || raw[s.count-1]!==s.previous){
    if(seal)return false;
    const start=hasStartHook(raw)?1:0;
    s={key,raw:new WeakRef(raw),mapping:stroke.pressureMapping,previous:raw[start],count:start,
      state:createLiveDabState(),points:[]};
    active.set(canvas,s);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const image=base();
    if(image)ctx.drawImage(image,0,0);
  }
  const pts=s.points;
  const end=seal && hasEndHook(raw) ? raw.length-1 : raw.length;
  if(s.count>end)return false;
  for(;s.count<end;s.count++){
    const p=raw[s.count], a=pts[pts.length-1];
    const x=p.x*factor,y=p.y*factor;
    // Match visibleRuns' subpixel spacing. Wait for the next sample before
    // accepting a possible lift-off hook.
    if(!seal && a && s.count===raw.length-1 && Math.hypot(x-a.x,y-a.y)<3.5)break;
    if(a && factor<1 && Math.abs((p.pressure??1)-(a.pressure??1))<=.05 &&
        Math.abs(x-a.x)<.5 && Math.abs(y-a.y)<.5) continue;
    pts.push(factor===1?p:{...p,x,y});
  }
  s.previous=raw[s.count-1];
  if(pts.length>1 || (seal && pts.length)){
    ctx.save();
    try{
      ctx.setTransform(matrix);
      renderLiveStrokeIncremental(ctx,{...stroke,size:stroke.size*factor,points:pts},s.state,false,seal,seal);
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
