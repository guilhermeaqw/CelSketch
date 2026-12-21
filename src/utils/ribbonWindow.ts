import type { Point } from '../types/harmony';
import { appendCurveSegments, smoothSpaced, trimEndpointHooks } from './brushGeometry';
import { hasStartHook } from './liveHoldback';

// Streaming counterpart of visibleRuns -> spaceControls -> subdivideCurve.
// Only use on one append-only, unclipped viewport run. The document keeps
// its original input for undo and export. No array here mirrors that input.
export class RibbonWindow {
  private next = 0;
  private nextStart = 1;
  private controls: Point[] = [];
  private raw: Point[] = [];
  private firstSegment = 1;
  private distance = 0;
  private started = false;
  private last?: Point;
  private readonly smoothing:number;
  private readonly factor:number;
  constructor(smoothing:number, factor:number) {
    this.smoothing=smoothing;
    this.factor=factor;
  }

  get retained(){return this.controls.length + this.raw.length;}


  advance(points:Point[]){
    const factor=this.factor;
    const scaled=(p:Point)=>factor===1 ? p : {...p,x:p.x*factor,y:p.y*factor};
    const raw=this.raw, controls=this.controls;
    // The final input is always visible, but may be discarded on the next
    // move. Neither it nor the preceding hook may enter the sealed span.
    for(;this.next<points.length-1;this.next++){
      const p=scaled(points[this.next]), a=raw[raw.length-1];
      if(!a || factor===1 || Math.abs((a.pressure??1)-(p.pressure??1))>.05 ||
         Math.abs(a.x-p.x)>=.5 || Math.abs(a.y-p.y)>=.5) raw.push(p);
    }
    if(!this.started){
      if(raw.length<5) return;
      this.started=true;
      if(hasStartHook(raw)) raw.shift();
      controls.push(raw[0]);
      this.last=raw[0];
    }
    const take=(p:Point,final:boolean)=>{
      const prev=this.last!;
      this.last=p;
      if(this.smoothing>0){
        const d=Math.hypot(p.x-prev.x,p.y-prev.y);
        if(d<.001)return;
        this.distance+=d;
        if(this.distance<2.6 && !final)return;
        this.distance=0;
      }
      controls.push(p);
    };
    for(let j=this.nextStart;j<raw.length-1;j++) take(raw[j],false);
    const saved=controls.length, distance=this.distance, last=this.last;
    const end=scaled(points[points.length-1]);
    const tail=trimEndpointHooks([...raw.slice(-3),end]);
    const hook=tail[tail.length-1]!==end;
    take(raw[raw.length-1],hook);
    if(!hook)take(end,true);
    const smooth=this.smoothing>0 ? smoothSpaced(controls,this.smoothing) : controls.slice();
    controls.length=saved;
    this.last=last;
    this.distance=distance;
    raw.splice(0,Math.max(0,raw.length-3));
    // Keep the two neighbours needed for smoothing, plus a midpoint.
    // raw now has one already-consumed predecessor before the anchor.
    this.nextStart=2;
    if(smooth.length<3)return;
    const curve:Point[]=this.firstSegment===1 ? [smooth[0]] : [];
    const ends:number[]=[];
    appendCurveSegments(smooth,curve,this.firstSegment,ends);
    const cut=saved-6;
    const sealed=cut>=this.firstSegment ? ends[cut] : 0;
    if(sealed){
      const drop=Math.max(0,cut-3);
      controls.splice(0,drop);
      this.firstSegment=cut+1-drop;
    }
    return {curve,sealed};
  }
}
