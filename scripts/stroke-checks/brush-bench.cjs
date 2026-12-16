async function benchmarkBrushes({ js, draw, pause, mouse, memory }) {
  const presets=await js("window.benchPresets");
  if(!presets?.length)throw Error('Run node scripts/build-brush-bench.cjs first and set CELSKETCH_BENCH_DIR');
  await draw(0);
  await pause(200);
  for(const id of presets){
    await js("window.benchStore.getState().selectBrushPreset("+JSON.stringify(id)+")");
    await pause(100);
    const times=[];
    await js("window.stalls.length=0");
    for(let k=0;k<10;k++){
      const t=performance.now();
      mouse('mouseDown',195,210+k*8);
      for(let i=1;i<=128;i++){
        mouse('mouseMove',195+3*i,Math.round(210+k*8+28*Math.sin(i/9)));
        if(i%16===0)await js("new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))");
      }
      mouse('mouseUp',579,Math.round(210+k*8+28*Math.sin(128/9)));
      await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
      times.push(Math.round(performance.now()-t));
    }
    await pause(200);
    const result=await js("(()=>{const s=window.benchStore.getState();const strokes=s.layers.find(l=>l.id===s.activeLayerId).frames[s.currentFrame];return [s.activeBrushPreset,s.brushSize,stalls.length,strokes.filter(st=>st.preset===s.activeBrushPreset).length]})()");
    if(result[0]!==id || result[3]<10)throw Error(id+JSON.stringify(result));
    times.sort((a,b)=>a-b);
    console.log(JSON.stringify({id,size:result[1],width,median:(times[4]+times[5])/2,max:times[9],stalls:result[2],mb:Math.round(memory())}));
    for(let k=0;k<10;k++)await js('window.benchStore.getState().undo()');
    await pause(180);
  }
}

module.exports = { benchmarkBrushes };
