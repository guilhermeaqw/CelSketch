import type { Stroke, Point } from '../types/harmony';
import { canAppendRibbon } from '../tiles/eligibility';
import { tileRect } from '../tiles/draftRestore';
import { makeRibbonRadius } from './paintBrush';
import { ribbonSurface } from './ribbonAppend';
import { RibbonWindow } from './ribbonWindow';
import { paintLongRibbon } from './longRibbon';
import { paintRibbonInkField, resetRibbonInkField } from './pressureInk';

type Rect={x:number;y:number;width:number;height:number};
type Session={
  raw:WeakRef<Point[]>; key:string; count:number; last:Point; mapping:Stroke['pressureMapping'];
  input:RibbonWindow; pending:Point[]; previous?:Rect;
};
// A history entry owns its original points, never the derived curve or mask.
const sessions=new WeakMap<HTMLCanvasElement,Session>();

function extent(points:Point[], m:DOMMatrix, size:number):Rect {
  const {a,b,c,d,e,f}=m;
  let x=Infinity,y=Infinity,r=-Infinity,bottom=-Infinity;
  for(const p of points){
    const u=a*p.x+c*p.y+e,v=b*p.x+d*p.y+f;
    x=Math.min(x,u);y=Math.min(y,v);r=Math.max(r,u);bottom=Math.max(bottom,v);
  }
  const pad=4+(size+6)*Math.hypot(a,b);
  return {x:x-pad,y:y-pad,width:r-x+2*pad,height:bottom-y+2*pad};
}

function union(a:Rect,b:Rect){
  const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
  return {x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,
    height:Math.max(a.y+a.height,b.y+b.height)-y};
}

// The mask owns the sealed coverage. Only the last unsealed batch and the
// smoothing neighbourhood survive a frame. Never adopt screen pixels as a cel.
export function viewportRibbon(ctx:CanvasRenderingContext2D,stroke:Stroke,
  view:{matrix:DOMMatrix;key:string},base:()=>HTMLCanvasElement|null,revision:string, seal=false){
  const raw=stroke.points, n=raw.length;
  if(n<8 || !canAppendRibbon(stroke) || typeof Path2D==='undefined')return false;
  const {canvas}=ctx, {width,height}=canvas;
  const scale=Math.hypot(view.matrix.a,view.matrix.b);
  if(!(scale>0 && scale<=2))return false;
  const factor=scale<.2 ? scale*2 : 1;
  const matrix=factor===1 ? view.matrix : view.matrix.scale(1/factor);
  const owned=ribbonSurface(canvas);
  if(!owned)return false;
  const {surface,sctx}=owned;
  const key=[revision,view.key,width,height,stroke.id,stroke.size,stroke.color,
    stroke.tool,stroke.smoothing,stroke.minSizeRatio,stroke.opacity,stroke.preset,stroke.alphaLock].join('/');
  const prev=sessions.get(canvas);
  const resume=prev && prev===surface.viewportOwner && prev.raw.deref()===raw && prev.key===key &&
    prev.mapping===stroke.pressureMapping && n>=prev.count && raw[prev.count-1]===prev.last;
  if(seal){
    if(!resume || n-prev.count>128 || sctx.isContextLost?.())return false;
    sessions.delete(canvas);
    if(n===prev.count){surface.viewportOwner=undefined;return true;}
  }
  const state:Session=resume ? prev : {raw:new WeakRef(raw),key,count:n,last:raw[n-1],mapping:stroke.pressureMapping,
    input:new RibbonWindow(stroke.smoothing??35,factor),pending:[]};
  surface.viewportOwner=undefined;
  surface.session=undefined;
  const batch=state.input.advance(raw);
  if(!batch)return false;
  const draft=factor===1 ? stroke : {...stroke,size:stroke.size*factor};
  const curve=state.pending.concat(batch.curve);
  const stable=state.pending.length+batch.sealed;
  const radius=makeRibbonRadius(draft,curve);
  const color=stroke.tool==='eraser'?'#000000':stroke.color;
  if(!resume) resetRibbonInkField(surface.field);
  if(stroke.pressureMapping){
    paintRibbonInkField(surface.field,sctx,curve,draft.size,color,stroke.pressureMapping,matrix);
    if(!surface.field.ctx || surface.field.ctx.isContextLost?.())return false;
  }
  const ink=stroke.pressureMapping ? surface.field : color;
  const current=extent(curve,matrix,draft.size);
  const region=state.previous ? union(state.previous,current) : current;
  const rect=tileRect(region,width,height);
  if(!resume){
    ctx.clearRect(0,0,width,height);
    const original=base();
    if(original)ctx.drawImage(original,0,0);
  }
  const sealed=paintLongRibbon(surface,ctx,sctx,draft,curve,radius,stable,resume?1:0,rect,base,ink,matrix);
  if(!sealed)return false;
  state.pending=curve.slice(sealed-1,stable);
  // Re-evaluate the mutable end when the next sample moves the midpoint.
  surface.field.next=state.pending.length;
  state.previous=extent(curve.slice(sealed-1),matrix,draft.size);
  state.count=n;
  state.last=raw[n-1];
  if(!seal){
    sessions.set(canvas,state);
    surface.viewportOwner=state;
  }
  return true;
}
