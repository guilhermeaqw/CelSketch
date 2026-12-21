const kinds=['','TypeError','RangeError','ReferenceError','SyntaxError','DOMException','Error'];
function fault(promise:boolean,error:unknown,line=-1,column=-1,local=false){
  // No exception message, stack trace, document name or URL.
  const kind=error instanceof Error ? Math.max(0,kinds.indexOf(error.name)) : 0;
  const api=window.harmonyAPI;
  if(api?.logDiagnostic)api.logDiagnostic('fault',[Number(promise),kind,line,column,Number(local)]);
  else api?.logEvent?.(promise?'renderer:rejection':'renderer:error',0);
}

type LongFrame=PerformanceEntry & {
  blockingDuration?:number;renderStart?:number;scripts?:readonly PerformanceEntry[];
};
export function observeRendererDiagnostics(){
  window.addEventListener('error',e=>fault(false,e.error,e.lineno,e.colno,e.filename?.startsWith('file:')));
  window.addEventListener('unhandledrejection',e=>fault(true,e.reason));
  if(!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame'))return;
  // A stalled frame can occur even if no JS task crosses the long-task
  // threshold. Keep the worst frame per delivery and rate-limit repeated stalls.
  let next=0,peak=0;
  new PerformanceObserver(list=>{
    if(document.hidden)return;
    let worst:LongFrame|undefined;
    for(const entry of list.getEntries()){
      if(entry.duration>=100 && (!worst || entry.duration>worst.duration))worst=entry;
    }
    if(!worst)return;
    const now=performance.now();
    if(now<next && worst.duration<=peak)return;
    peak=worst.duration;
    next=now+1000;
    const scripts=worst.scripts?.reduce((sum,e)=>sum+e.duration,0)??-1;
    const rendering=worst.renderStart?Math.max(0,worst.startTime+worst.duration-worst.renderStart):-1;
    window.harmonyAPI?.logDiagnostic?.('frame',[worst.duration,worst.blockingDuration??-1,scripts,rendering,
      Number(document.hasFocus()),Number(!!(window as Window&{__celsketchDrawing?:boolean}).__celsketchDrawing)]);
  }).observe({type:'long-animation-frame'});
}
