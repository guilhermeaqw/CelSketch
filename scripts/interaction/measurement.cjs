function createMeasurement({ app, wc, js, pause, x, y, report, save }) {
  const includeHeap = process.argv.includes('--memory');
  function snapshot() {
    const all = app.getAppMetrics();
    const pid = wc.getOSProcessId();
    const renderer = all.find(m => m.pid === pid);
    if (!renderer) throw Error('Missing renderer metrics for PID ' + pid);
    return {
      renderer,
      gpu: all.find(m => m.type === 'GPU'),
      main: all.find(m => m.type === 'Browser')
    };
  }

  // Keep the tuple consumed by navigation and session mode.
  function metrics() {
    const { renderer, gpu } = snapshot();
    return [renderer.cpu.cumulativeCPUUsage, gpu?.cpu.cumulativeCPUUsage,
      Math.round(renderer.memory.workingSetSize / 1024)];
  }

  async function playInput(n, stroke, start) {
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
  }

  const send=(type,i,held)=>wc.sendInputEvent({type,button:'left',clickCount:1,
    modifiers:held?['leftButtonDown']:[],x:x+Math.round(270*Math.sin(i/67)),y:y+Math.round(110*Math.sin(i/24))});
  async function run(name,n,stroke=0,{ compareEnds = false } = {}){
    await pause(300);
    await js('inStroke=[];frames=[];releases=[];events=[];window.dispatchTimes=[];moves=0;stalls=[];window.pixelReads=[];window.slowFrames=[];window.gapDetails=[];counts={};void 0');
    await js('performance.mark('+JSON.stringify(name)+');void 0');
    const before = snapshot();
    const workingSetMiB = {};
    let samples = 0;
    function record(current) {
      for (const key of ['renderer', 'main', 'gpu']) {
        const proc = current[key];
        if (proc?.pid !== before[key]?.pid) throw Error(key + ' process changed');
        if (!proc) {
          workingSetMiB[key] = null;
          continue;
        }
        const value = proc.memory?.workingSetSize / 1024;
        if (!Number.isFinite(value)) throw Error('Missing working set for ' + key);
        const stats = workingSetMiB[key] ??= { pid: proc.pid, before: value, peak: value };
        stats.peak = Math.max(stats.peak, value);
        stats.after = value;
      }
      samples++;
    }

    record(before);
    let after, end, endMs, sampleError;
    const startMs = Date.now(), start = performance.now();
    let previous = before, at = start, peakCpuCores = 0;
    function sample(current) {
      const now = performance.now();
      const elapsed = now - at;
      if (elapsed >= 100) {
        const delta = current.renderer.cpu.cumulativeCPUUsage - previous.renderer.cpu.cumulativeCPUUsage;
        peakCpuCores = Math.max(peakCpuCores, delta * 1000 / elapsed);
        previous = current;
        at = now;
      }
      record(current);
    }
    const sampler = setInterval(() => {
      try {
        sample(snapshot());
      } catch (error) {
        sampleError = error;
        clearInterval(sampler);
      }
    }, 150);
    try {
      await playInput(n, stroke, start);
      if(process.argv.includes('--read-probe'))await pause(1200);
      end = performance.now();
      endMs = Date.now();
      if (sampleError) throw sampleError;
      after = snapshot();
      sample(after);
    } finally {
      clearInterval(sampler);
    }

    // Read the renderer heap before sorting and allocating the statistics report.
    const heapBytes = includeHeap ? await js('performance.memory.usedJSHeapSize') : undefined;
    if (includeHeap && !Number.isFinite(heapBytes)) throw Error('Missing renderer heap usage');
    // Capture chronological samples before pct() sorts the arrays in place.
    const trace = compareEnds ? await js('({frames:inStroke.slice(1), releases})') : null;
    const d=await js(`(()=>{
      function pct(a){a.sort((a,b)=>a-b);return [a.length,...[.5,.95,1].map(x=>Math.round(a[Math.ceil(a.length*x)-1]||0))]}
      return {during:pct(inStroke),over50:inStroke.filter(ms=>ms>50).length,release:pct(releases),frames:pct(frames),eventAgeMs:pct(events),syntheticDispatchMs:pct(dispatchTimes),moves,stalls:pct(stalls),pixelReads:window.pixelReads,gaps:window.gapDetails,slowFrames:window.slowFrames.slice(-10),counts};
    })()`);
    const cpuMs = key => Math.round(
      (after[key].cpu.cumulativeCPUUsage - before[key].cpu.cumulativeCPUUsage) * 1000
    );
    const block = {
      name, startMs, endMs, ms: Math.round(end - start),
      cpu: cpuMs('renderer'),
      gpuProcessCpu: after.gpu ? cpuMs('gpu') : null,
      mainProcessCpu: after.main ? cpuMs('main') : null,
      peak: Math.round(workingSetMiB.renderer.peak),
      MiB: Math.round(workingSetMiB.renderer.after),
      workingSetMiB, samples, peakCpuCores: Number(peakCpuCores.toFixed(2)), ...d
    };
    if (trace) {
      // Skip the first interval spanning pointerdown. Release ends at the second rAF.
      const size = Math.floor(trace.frames.length / 4);
      if (!size || trace.releases.length !== 1) throw Error('Incomplete continuous stroke: ' + name);
      function summarize(values) {
        values.sort((a,b) => a-b);
        const percentile = p => values[Math.ceil(size*p)-1];
        return { frames: size, p50Ms: percentile(.5), p95Ms: percentile(.95), maxMs: values[size-1] };
      }
      const first = summarize(trace.frames.slice(0, size));
      const last = summarize(trace.frames.slice(-size));
      block.continuousStroke = {
        firstQuarter: first, lastQuarter: last,
        p95DeltaMs: last.p95Ms - first.p95Ms,
        releaseMs: trace.releases[0], worstGapMs: trace.frames.reduce((a,b) => Math.max(a,b), 0)
      };
    }
    if (includeHeap) {
      block.heapBytes = heapBytes;
      block.heapMiB = Math.round(heapBytes / 1048576);
    }
    if(stroke && (d.release[0]!==n/stroke || !d.moves || !d.counts.drawImage))throw Error('Invalid input batch '+JSON.stringify(block));
    report.blocks.push(block);save();console.log(JSON.stringify(block));
  }
  return { metrics, send, run };
}

module.exports = { createMeasurement };
