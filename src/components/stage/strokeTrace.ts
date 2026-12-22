import type { PointerEvent } from 'react';
import type { Stroke } from '../../types/harmony';
type Event = PointerEvent<HTMLCanvasElement>;
type Handler = (event:Event)=>void;
const presets=['','sai_pen','sai_inkpen','fio_ink','node_kuro','air_soft','sai_pencil','sai_binary',
  'csp_line','csp_sketch','sketch_graphite','sai_airbrush','sai_brush','sai_water','sai_marker',
  'node_mina','node_trama','node_sumi','sai_opacity_pen','blur_drag','blur_smudge','blur_soft'];
import { gestureSamples } from '../../utils/actionTrace.ts';
type Trace = {
  samples?:ReturnType<typeof gestureSamples>;
  frames:number; first:number; firstFrame:number; gaps:number; severe:number; peakAt:number;
  nextReport:number; points:number; delay:number; preset:number; recent:{at:number;gap:number}[];
  id:number; start:number; moves:number; worst:number; down:number; last:number; gap:number; raf:number; abort:()=>void };
const traces = new WeakMap<HTMLCanvasElement,Trace>();
let sequence=0;

// Monotone queue for the last second. Never keep an event, point array or
// preview alive for the delayed measurement after pointerup.
function interval(t:Trace,now:number,frame:boolean){
  const elapsed=now-t.start, gap=now-t.last;
  if(gap>t.gap){t.peakAt=elapsed;t.gap=gap;}
  if(t.last-t.start<1000)t.first=Math.max(t.first,gap);
  if(gap>=50)t.gaps++;
  if(gap>=100)t.severe++;
  if(frame && ++t.frames===1)t.firstFrame=elapsed;
  const q=t.recent;
  while(q.length && q[q.length-1].gap<=gap)q.pop();
  while(q.length && (q.length>=512 || q[0].at<now-1000))q.shift();
  q.push({at:now,gap});
  t.last=now;
}

function afterRelease(values:number[],start:number,measure:boolean){
  const log=window.harmonyAPI?.logDiagnostic;
  if(!log)return;
  if(!measure || document.hidden)return log('stroke',values);
  const timer=window.setTimeout(()=>{cancelAnimationFrame(raf);log('stroke',values);},3000);
  const raf=requestAnimationFrame(()=>{
    window.clearTimeout(timer);
    if(!document.hidden)values[10]=performance.now()-start;
    log('stroke',values);
  });
}

function send(t:Trace,phase:string,elapsed:number){
  window.harmonyAPI?.logStroke?.(phase,[t.id,t.down,t.moves,t.worst,elapsed,t.gap,performance.now()-t.start]);
}

export function startTrace(e:Event, handler:Handler, draft:{current:Stroke|null}){
  const canvas=e.currentTarget, before=draft.current, start=performance.now();
  handler(e);
  const stroke=draft.current;
  if(!stroke || stroke===before || !['brush','pencil','eraser'].includes(stroke.tool))return;
  const t:Trace={id:++sequence,start,frames:0,first:0,firstFrame:-1,gaps:0,severe:0,peakAt:0,recent:[],
    nextReport:5000,points:stroke.points.length,delay:-1,preset:Math.max(0,presets.indexOf(stroke.preset??'')),moves:0,worst:0,down:performance.now()-start,last:start,gap:0,raf:0,abort:()=>finishTrace(canvas,'cancel')};
  finishTrace(canvas,'cancel');
  t.samples=gestureSamples(t.id,start,canvas);
  t.samples?.point(e.clientX,e.clientY,e.pressure,start);
  traces.set(canvas,t);
  window.addEventListener('blur',t.abort);
  window.harmonyAPI?.logStroke?.('start',[t.id,t.down,stroke.size,stroke.opacity],stroke.tool,e.pointerType);
  function tick(){
    if(traces.get(canvas)!==t)return;
    if(!canvas.isConnected || !draft.current)return finishTrace(canvas,'cancel');
    const now=performance.now();
    interval(t,now,true);
    t.points=draft.current.points.length;
    if(now-start>=t.nextReport){
      t.nextReport=now-start+5000;
      window.harmonyAPI?.logDiagnostic?.('progress',[t.id,now-start,t.points,t.gap,t.gaps]);
    }
    t.raf=requestAnimationFrame(tick);
  }
  t.raf=requestAnimationFrame(tick);
}

export function moveTrace(e:Event,handler:Handler,owned:boolean){
  const t=owned && traces.get(e.currentTarget);
  if(!t)return handler(e);
  const at=performance.now();
  handler(e);
  t.samples?.point(e.clientX,e.clientY,e.pressure,at);
  t.moves++;
  if(e.timeStamp>0 && e.timeStamp<=at)t.delay=Math.max(t.delay,at-e.timeStamp);
  t.worst=Math.max(t.worst,performance.now()-at);
}

export function finishTrace(canvas:HTMLCanvasElement,phase:string,elapsed=0,points?:number){
  const t=traces.get(canvas);
  if(!t)return;
  window.removeEventListener('blur',t.abort);
  traces.delete(canvas);
  cancelAnimationFrame(t.raf);
  const now=performance.now();
  t.points=points??t.points;
  interval(t,now,false);
  t.samples?.flush();
  send(t,phase,elapsed);
  afterRelease([t.id,t.points,t.frames,t.first,t.recent[0].gap,t.gaps,t.severe,t.peakAt,t.firstFrame,t.delay,-1,t.preset],
    now-elapsed,phase==='end');
}
