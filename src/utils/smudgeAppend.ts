import type { Stroke } from '../types/harmony';
import { liveBrushPreview } from './kuroPreview';
import { outsideSmudge } from './outsideSmudge';
import { globalEcoMode } from './renderQuality';
import { strokeCurve } from './strokeCurve';
import { smudgeRegion } from './smudgeRegion';

type Dab = { x:number; y:number; radius:number; strength:number };
type Area = { x:number; y:number; w:number; h:number };
type Context = CanvasRenderingContext2D;
type Background = () => HTMLCanvasElement | null;
type Checkpoint = {
  key:string;
  dabs:Dab[];
  cut:number;
  start:number;
  half:number;
  paint:Uint8ClampedArray;
  visits:Int32Array;
  changed:boolean;
  area:Area;
  pixels:Uint8ClampedArray;
  undo:HTMLCanvasElement;
};

const checkpoints = new WeakMap<HTMLCanvasElement, Checkpoint>();

export function invalidateSmudgeAppend(canvas:HTMLCanvasElement) {
  checkpoints.delete(canvas);
}

function sharedCount(previous:Dab[], dabs:Dab[]) {
  const end=Math.min(previous.length,dabs.length);
  for(let i=0;i<end;i++){
    const p=previous[i],q=dabs[i];
    if(p.x!==q.x || p.y!==q.y || p.radius!==q.radius || p.strength!==q.strength) return i;
  }
  return end;
}

// The previous tail can extend outside the new block. Only their intersection
// is relevant: all writes before the checkpoint are inside both rectangles.
function overlay(old:Checkpoint, area:Area, pixels:Uint8ClampedArray) {
  const a=old.area;
  const x=Math.max(area.x,a.x), right=Math.min(area.x+area.w,a.x+a.w);
  const bottom=Math.min(area.y+area.h,a.y+a.h);
  if (right<=x) return;
  for (let y=Math.max(area.y,a.y); y<bottom; y++) {
    const offset=((y-a.y)*a.w+x-a.x)*4;
    pixels.set(old.pixels.subarray(offset,offset+(right-x)*4),((y-area.y)*area.w+x-area.x)*4);
  }
}

function snapshot<T extends Uint8ClampedArray | Int32Array>(previous:T|undefined, source:T, length:number) {
  if (previous?.length!==length) return source.slice(0,length) as T;
  previous.set(source.subarray(0,length));
  return previous;
}

export class SmudgeFrame {
  private old?:Checkpoint;
  private shared=0;
  private key:string;
  private background:Background;
  private final:boolean;
  constructor(key:string, background:Background, final=false) {
    this.final=final;
    this.key=key;
    this.background=background;
  }

  get resumed() { return !!this.old; }

  begin(ctx:Context,dabs:Dab[],half:number,paint:Uint8ClampedArray,visits:Int32Array) {
    const canvas=ctx.canvas;
    const old=checkpoints.get(canvas);
    invalidateSmudgeAppend(canvas);
    if (old && old.key===this.key && old.half===half) this.shared=sharedCount(old.dabs,dabs);
    if (old && this.shared>=old.cut) {
      const {x,y,w,h}=old.area;
      ctx.clearRect(x,y,w,h);
      ctx.drawImage(old.undo,x,y);
      paint.set(old.paint);
      visits.set(old.visits);
      this.old=old;
      return old.start;
    }
    this.reset(ctx);
    return 0;
  }

  reset(ctx:Context) {
    const canvas=ctx.canvas;
    invalidateSmudgeAppend(canvas);
    const base=this.background();
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if (base) ctx.drawImage(base,0,0);
  }

  // Resume inside the original 512px group, preserving its single canvas
  // round trip. Earlier complete groups are already on the destination.
  mix(ctx:Context,dabs:Dab[],start:number,end:number,area:Area,half:number,
      pixels:Uint8ClampedArray,paint:Uint8ClampedArray,visits:Int32Array,
      run:(from:number,to:number)=>boolean) {
    const old=this.old?.start===start ? this.old : undefined;
    this.old=undefined;
    if (old) overlay(old,area,pixels);
    const from=old?.cut ?? start;
    let changed=old?.changed ?? false;
    // Lag one frame behind the observed common prefix. This is only a performance
    // heuristic: begin verifies every saved dab even after in-place edits.
    const cut=Math.max(from,start+1,Math.min(end-2,this.shared));
    if (this.final || end!==dabs.length) return run(from,end) || changed;
    if (run(from,cut)) changed=true;
    const {x,y,w,h}=area;
    const undo=old?.undo ?? document.createElement('canvas');
    if (!old || old.area.x!==x || old.area.y!==y || old.area.w!==w || old.area.h!==h) {
      if (undo.width!==w) undo.width=w;
      if (undo.height!==h) undo.height=h;
      const c=undo.getContext('2d',{willReadFrequently:true})!;
      c.clearRect(0,0,w,h);
      c.drawImage(ctx.canvas,x,y,w,h,0,0,w,h);
    }
    const n=(half*2+1)**2;
    checkpoints.set(ctx.canvas,{
      key:this.key,dabs,cut,start,half,changed,area,undo,
      pixels:snapshot(old?.pixels,pixels,pixels.length),
      paint:snapshot(old?.paint,paint,n*4),visits:snapshot(old?.visits,visits,n)
    });
    return run(cut,end) || changed;
  }
}

// Requires exclusive use of an unclipped identity layer buffer between calls.
// Change revision with the base and invalidate on cancellation or other writes.
// final uses committed geometry and consumes the checkpoint without saving another.
// true includes an empty result: the destination then contains exactly the base.
export function paintSmudgeAppend(ctx:Context,stroke:Stroke,background:Background,revision:string,final=false) {
  const {canvas}=ctx;
  if ((stroke.preset!=='blur_smudge' && stroke.preset!=='blur_drag' && stroke.preset!=='smudge:pigment') ||
      (stroke.tool!=='brush' && stroke.tool!=='pencil') || stroke.pressureMapping?.stamp ||
      stroke.clipPolys?.length || !ctx.getTransform().isIdentity) {
    invalidateSmudgeAppend(canvas);
    return false;
  }
  const key=JSON.stringify([revision,canvas.width,canvas.height,stroke.id,stroke.preset,!!stroke.alphaLock]);
  const frame=new SmudgeFrame(key,background,final);
  if (stroke.points.length<2 || !(stroke.size>0 && stroke.opacity>0)) {
    frame.reset(ctx);
    return true;
  }
  const smoothing=stroke.smoothing??35;
  const points=final ? strokeCurve(stroke.points,smoothing) : liveBrushPreview(stroke,smoothing).points;
  if (outsideSmudge(ctx,points,stroke.size,false)) frame.reset(ctx);
  else smudgeRegion(ctx,points,stroke,stroke.opacity,globalEcoMode ? 1.55 : 1,frame);
  return true;
}
