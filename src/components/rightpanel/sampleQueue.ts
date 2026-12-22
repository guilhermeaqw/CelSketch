import { isDrawingNow } from '../../utils/deferredWork';

// Sliders get the next frame. Gallery samples share one short frame budget.
// Each mounted canvas owns a cancellable job, including its pressure curves.
const jobs=new Set<()=>void>();
let frame=0;
let retry:ReturnType<typeof setTimeout> | undefined;
function pump(){
  frame=0;
  if(isDrawingNow()){
    retry=setTimeout(()=>{retry=undefined;queueFrame()},90);
    return;
  }
  const end=performance.now()+3;
  try{
    for(const job of jobs){
      jobs.delete(job);
      job();
      if(performance.now()>=end)break;
    }
  } finally {queueFrame()}
}
function queueFrame(){
  if(jobs.size && !frame && retry===undefined)frame=requestAnimationFrame(pump);
}

export function scheduleSample(list:boolean,job:()=>void){
  if(!list){
    const id=requestAnimationFrame(job);
    return ()=>cancelAnimationFrame(id);
  }
  jobs.add(job);
  queueFrame();
  return ()=>{
    jobs.delete(job);
    if(!jobs.size){
      if(frame)cancelAnimationFrame(frame);
      if(retry!==undefined)clearTimeout(retry);
      frame=0;
      retry=undefined;
    }
  };
}
