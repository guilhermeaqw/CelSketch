// Serialized into the renderer. Measure only the read, excluding stack and DOM inspection.
module.exports=function measureRead(ctx,fn,args,index){
  const start=performance.now();
  const result=fn.apply(ctx,args);
  const ms=performance.now()-start;
  const reads=window.pixelReads;
  if(index<=3 || ms>=4){
    let slot=reads.length;
    if(slot>=12){
      slot=3;
      for(let i=4;i<reads.length;i++)if(reads[i].ms<reads[slot].ms)slot=i;
      if(ms<=reads[slot].ms)return result;
    }
    reads[slot]={index,at:Math.round(performance.timeOrigin+start),ms,width:args[2],height:args[3],
      navigator:!!ctx.canvas.closest?.('.panel-navigator'),
      tool:document.querySelector('.tool-btn.active')?.title,
      stack:new Error().stack?.split('\n').slice(2,7).map(s=>s.replace(/file:.*[/\\]/,'').trim())};
  }
  return result;
};
