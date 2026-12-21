let sequence=0,last=-Infinity;
// Wall time includes yielding between slices. Measure only synchronous work
// inside next(), keeping drawing deferrals separate from computation.
export function traceNavigator(job:Generator,canvas:HTMLCanvasElement,mode:number){
  const id=++sequence,start=performance.now();
  if(mode===0)window.harmonyAPI?.logDiagnostic?.('begin',[id,0]);
  let busy=0,peak=0,count=0,paused=0,since=-1;
  return {
    pause(){if(since<0)since=performance.now();},
    done(){
      const before=performance.now();
      if(since>=0){paused+=before-since;since=-1;}
      const done=job.next().done;
      const end=performance.now(),dt=end-before;
      peak=Math.max(peak,dt);busy+=dt;count++;
      const testing = typeof (window as Window & {__sharedHits?:number}).__sharedHits === 'number';
      if(done && (testing || mode===0 || ((end-start>=100 || peak>=50) && end-last>=1000))){
        last=end;
        window.harmonyAPI?.logDiagnostic?.('navigator',
          [id,end-start,busy,peak,count,canvas.width,canvas.height,paused,mode]);
      }
      return done;
    }
  };
}
