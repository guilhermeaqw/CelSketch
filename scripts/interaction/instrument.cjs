module.exports = function instrument(stress){
    const c=document.querySelector('[data-drawing-canvas]'),r=c.getBoundingClientRect();
    window.stalls=[];window.moves=0;
    window.pixelReads=[];window.slowFrames=[];window.gapDetails=[];window.lastPenStart=0;
    if (stress && PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
      new PerformanceObserver(list=>{
        for(const e of list.getEntries()) {
          const scripts=e.scripts.reduce((sum,s)=>sum+s.duration,0);
          slowFrames.push({ms:Math.round(e.duration), scripts:Math.round(scripts),
            render:e.renderStart ? Math.round(e.startTime+e.duration-e.renderStart) : null});
        }
      }).observe({type:'long-animation-frame'});
    }
    new PerformanceObserver(l=>stalls.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});
    window.addEventListener('pointermove',e=>{if(e.buttons&1)window.moves++},true);
    return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
};
