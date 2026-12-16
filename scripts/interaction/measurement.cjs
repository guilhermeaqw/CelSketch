function createMeasurement({ app, wc, js, pause, x, y, report, save }) {
  function metrics(){const all=app.getAppMetrics(),r=all.find(m=>m.pid===wc.getOSProcessId()),g=all.find(m=>m.type==='GPU');
    return [r.cpu.cumulativeCPUUsage,g?.cpu.cumulativeCPUUsage,Math.round(r.memory.workingSetSize/1024)]}
  const send=(type,i,held)=>wc.sendInputEvent({type,button:'left',clickCount:1,
    modifiers:held?['leftButtonDown']:[],x:x+Math.round(270*Math.sin(i/67)),y:y+Math.round(110*Math.sin(i/24))});
  async function run(name,n,stroke=0){
    await pause(300);
    await js('inStroke=[];frames=[];releases=[];events=[];window.dispatchTimes=[];moves=0;stalls=[];counts={};void 0');
    await js('performance.mark('+JSON.stringify(name)+');void 0');
    const before=metrics(),startMs=Date.now(),start=performance.now();
    let peak=before[2];
    const sampler=setInterval(()=>{peak=Math.max(peak,metrics()[2])},150);
    if(!n)await pause(1200);
    if(n && stroke>0 && process.argv.includes('--pen')){
      const result=await js(`(async()=>{
        const c=document.querySelector('[data-drawing-canvas]');
        const start=performance.now();
        const send=(type,i,from)=>{
          const sample=j=>new PointerEvent(type,{pointerId:91,isPrimary:true,pointerType:'pen',
            button:type==='pointermove'?-1:0,buttons:type==='pointerup'?0:1,
            clientX:${x}+270*Math.sin(j/67),clientY:${y}+110*Math.sin(j/24),
            pressure:type==='pointerup'?0:${process.argv.includes('--constant-pressure')?'.52':'.52+.44*Math.sin(j/35)'},bubbles:true,cancelable:true});
          const e=sample(i);
          if(type==='pointermove')Object.defineProperty(e,'getCoalescedEvents',{value:()=>Array.from({length:i-from+1},(_,k)=>sample(from+k))});
          const sent = performance.now();
          c.dispatchEvent(e);
          dispatchTimes.push(performance.now() - sent);
        };
        for(let i=0;i<${n};){
          if(i%${stroke}===0)send('pointerdown',i,i);
          do {
            await new Promise(requestAnimationFrame);
          } while(Math.floor((performance.now()-start)/8)<i);
          const last=Math.min(Math.floor((performance.now()-start)/8),i+${stroke}-1-i%${stroke});
          send('pointermove',last,i);
          i=last+1;
          if(i%${stroke}===0)send('pointerup',last,last);
        }
        return true;
      })()`);
      if(!result)throw Error('Missing pen input');
    }else for(let i=0;i<n;i++){
      const t=start+i*8;
      if(performance.now()<t)await pause(t-performance.now());
      if(stroke&&i%stroke===0)send('mouseDown',i,true);
      send('mouseMove',i,!!stroke);
      if(stroke&&(i%stroke===stroke-1||i===n-1))send('mouseUp',i,false);
    }
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const end=performance.now(),endMs=Date.now(),after=metrics();
    const d=await js(`(()=>{
      function pct(a){a.sort((a,b)=>a-b);return [a.length,...[.5,.95,1].map(x=>Math.round(a[Math.ceil(a.length*x)-1]||0))]}
      return {during:pct(inStroke),over50:inStroke.filter(ms=>ms>50).length,release:pct(releases),frames:pct(frames),eventAgeMs:pct(events),syntheticDispatchMs:pct(dispatchTimes),moves,stalls:pct(stalls),counts};
    })()`);
    clearInterval(sampler);
    const block={name,startMs,endMs,peak:Math.max(peak,after[2]),ms:Math.round(end-start),cpu:Math.round((after[0]-before[0])*1000),gpuProcessCpu:Math.round((after[1]-before[1])*1000),MiB:after[2],...d};
    if(process.argv.includes('--memory'))block.heapMiB=await js('Math.round(performance.memory.usedJSHeapSize/1048576)');
    if(stroke && (d.release[0]!==n/stroke || !d.moves || !d.counts.drawImage))throw Error('Invalid input batch '+JSON.stringify(block));
    report.blocks.push(block);save();console.log(JSON.stringify(block));
  }
  return { metrics, send, run };
}

module.exports = { createMeasurement };
