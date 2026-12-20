type Runs = ReadonlyMap<number, {left:number; right:number}>;
export const liveTiles = { count:0, total:0, partial:false, time:0, unique:0, frames:0, full:0, scene:'' };
let lastId:string|undefined;
let columns=0;
let used=new Uint8Array();
let pending:Runs|undefined;
let tileCount=0;

export function startPaint() { pending=undefined; }
export function markClip(rows:Runs, count:number) {
  pending=rows;
  tileCount=count;
}

// Count completed onscreen draft passes only. A full redraw is not a tiled
// pass and must never turn the first frame into 100% tile coverage.
export function finishPaint(canvas:HTMLCanvasElement, id:string, scene:string) {
  const width=Math.ceil(canvas.width/64);
  const total=width*Math.ceil(canvas.height/64);
  const stats=liveTiles;
  if(lastId!==id || stats.scene!==scene || total!==stats.total || width!==columns) {
    lastId=id;
    columns=width;
    stats.scene=scene;
    stats.total=total;
    stats.frames=stats.full=stats.unique=0;
    if(used.length!==total)used=new Uint8Array(total);
    else used.fill(0);
  }
  stats.frames++;
  stats.time=performance.now();
  stats.partial=!!pending;
  stats.count=pending ? tileCount : 0;
  if(!pending){stats.full++;return;}
  for(const [row,{left,right}] of pending){
    const offset=row*columns;
    for(let i=offset+left;i<offset+right;i++){
      if(!used[i]){used[i]=1;stats.unique++;}
    }
  }
  pending=undefined;
}

// Pen-up outcome instrumentation: why the first frame after release fell
// back to a full recompose instead of the local clip, and why the live
// buffer was not adopted as the committed bitmap (replay instead).
// Counters only, no behavior change: one activity-log line per fallback
// stroke (reason is a kebab code), readable by the F9 monitor and benches.
export const penUpStats = {
  local:0, fallback:0, adopted:0, replay:0,
  lastReason:'', time:0,
  reasons:{} as Record<string,number>
};
function notePenUp(kind:'local'|'fallback'|'adopted'|'replay', reason:string) {
  penUpStats[kind]++;
  penUpStats.time=performance.now();
  if (!reason) return;
  penUpStats.reasons[reason]=(penUpStats.reasons[reason] ?? 0)+1;
  penUpStats.lastReason=reason;
  // The activity log only accepts [a-zA-Z:_-]{1,64} event names.
  if (typeof window !== 'undefined') window.harmonyAPI?.logEvent?.(reason,0);
}
export const notePenUpLocal = () => notePenUp('local','');
export const notePenUpFallback = (reason:string) => notePenUp('fallback','penup:'+reason);
export const noteAdoptionTaken = () => notePenUp('adopted','');
export const noteAdoptionReplay = (reason:string) => notePenUp('replay','adoption:'+reason);
// A refused adoption stays pending and is rechecked on later paints of the
// same cel; count each offered buffer once so the log is per stroke.
const notedReplays = new WeakSet<object>();
export function noteAdoptionReplayOnce(token:object, reason:string) {
  if (notedReplays.has(token)) return;
  notedReplays.add(token);
  noteAdoptionReplay(reason);
}
