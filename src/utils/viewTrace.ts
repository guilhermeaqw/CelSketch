// One marker per burst. No pointer coordinates. Keep measuring briefly after
// the last zoom change, when the full-resolution surface is restored.
let active=false, start=0,last=0,until=0,from=0,to=0,peak=0,count=0,zoom=false;
export function noteViewChange(before:number,after:number){
  if(!window.harmonyAPI?.logDiagnostic || document.hidden)return;
  const now=performance.now();
  if(!active){
    active=true;
    start=last=now;
    count=peak=0;
    from=before;
    zoom=false;
    requestAnimationFrame(check);
  }
  count++;
  to=after;
  zoom ||= before!==after;
  until=now+500;
}

function check(){
  const now=performance.now();
  if(document.hidden){active=false;return;}
  peak=Math.max(peak,now-last);
  last=now;
  if(now<until){requestAnimationFrame(check);return;}
  active=false;
  window.harmonyAPI?.logDiagnostic?.('view',[Number(zoom),from,to,count,until-500-start,peak]);
}
