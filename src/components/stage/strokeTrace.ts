import type { PointerEvent } from 'react';
import type { Stroke } from '../../types/harmony';
type Event = PointerEvent<HTMLCanvasElement>;
type Handler = (event:Event)=>void;
type Trace = { id:number; start:number; moves:number; worst:number; down:number; last:number; gap:number; raf:number; abort:()=>void };
const traces = new WeakMap<HTMLCanvasElement,Trace>();
let sequence=0;

function send(t:Trace,phase:string,elapsed:number){
  window.harmonyAPI?.logStroke?.(phase,[t.id,t.down,t.moves,t.worst,elapsed,t.gap,performance.now()-t.start]);
}

export function startTrace(e:Event, handler:Handler, draft:{current:Stroke|null}){
  const canvas=e.currentTarget, before=draft.current, start=performance.now();
  handler(e);
  const stroke=draft.current;
  if(!stroke || stroke===before || !['brush','pencil','eraser'].includes(stroke.tool))return;
  const t={id:++sequence,start,moves:0,worst:0,down:performance.now()-start,last:start,gap:0,raf:0,abort:()=>finishTrace(canvas,'cancel')};
  finishTrace(canvas,'cancel');
  traces.set(canvas,t);
  window.addEventListener('blur',t.abort);
  window.harmonyAPI?.logStroke?.('start',[t.id,t.down,stroke.size,stroke.opacity],stroke.tool,e.pointerType);
  function tick(){
    if(traces.get(canvas)!==t)return;
    if(!canvas.isConnected || !draft.current)return finishTrace(canvas,'cancel');
    const now=performance.now();
    t.gap=Math.max(t.gap,now-t.last);
    t.last=now;
    t.raf=requestAnimationFrame(tick);
  }
  t.raf=requestAnimationFrame(tick);
}

export function moveTrace(e:Event,handler:Handler,owned:boolean){
  const t=owned && traces.get(e.currentTarget);
  if(!t)return handler(e);
  const at=performance.now();
  handler(e);
  t.moves++;
  t.worst=Math.max(t.worst,performance.now()-at);
}

export function finishTrace(canvas:HTMLCanvasElement,phase:string,elapsed=0){
  const t=traces.get(canvas);
  if(!t)return;
  window.removeEventListener('blur',t.abort);
  traces.delete(canvas);
  cancelAnimationFrame(t.raf);
  t.gap=Math.max(t.gap,performance.now()-t.last);
  send(t,phase,elapsed);
}
