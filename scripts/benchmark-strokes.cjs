// Adapted from ../../thumb-preview.cjs. Only shell IPC is simulated.
const {app, BrowserWindow, ipcMain}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const { checkMixer, checkColors, checkAdjustment, checkGraph } = require('./stroke-checks/tools.cjs');
const { checkUI, checkDock } = require('./stroke-checks/workspace.cjs');
const { checkSmudge, checkDryBrush, checkStamp, checkSumi } = require('./stroke-checks/brushes.cjs');
const { checkCurve } = require('./stroke-checks/curve.cjs');
const { benchmarkHistory, checkHistory } = require('./stroke-checks/history.cjs');
const { checkQuickBrush } = require('./stroke-checks/quick-brush.cjs');
const { checkUpdate } = require('./stroke-checks/update.cjs');
const { checkRecording } = require('./stroke-checks/recording.cjs');
const { benchmarkBrushes } = require('./stroke-checks/brush-bench.cjs');
const root=path.resolve(__dirname,'..');
const version=require('../package.json').version;
if(process.argv.includes('--software-only')) app.disableHardwareAcceleration();
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'celsketch-perf-'));
app.setPath('userData',profile);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
require('./bench-shell.cjs').registerBenchmarkShell(ipcMain, version);
const testRec = process.argv.includes('--rec-check');
const recording=testRec || process.argv.includes('--record');
let saved=0;
if(testRec)ipcMain.handle('file:saveBinaryFile',(_,data)=>{
  const file=path.join(profile,'rec-'+(++saved)+'.mp4');
  fs.writeFileSync(file,data.bytes);
  return {canceled:false,filePath:file};
});
const width=process.argv.includes('--4k')?3840:1920;
const count=process.argv.includes('--100')?100:50;
const mode=process.argv.includes('--eco')?'eco':'auto';
const frames=[];
const audit=process.argv.includes('--audit');
const hashes=new Set();
const sequence=[];
const crypto=require('node:crypto');
ipcMain.handle('file:pickDirectory',()=>({canceled:false,dirPath:profile}));
ipcMain.handle('file:getNextStepNumber',()=>1);
ipcMain.handle('file:writeFrameToDir',(_,frame)=>{
  if(!frame.dataUrl.startsWith('data:image/jpeg;base64,')) throw Error('Invalid frame');
  if(audit){const hash=crypto.createHash('sha256').update(frame.dataUrl).digest('hex');hashes.add(hash);sequence.push(hash)}
  if(process.argv.includes('--disk')){
    const folder=path.join(profile,'jpeg-copies');
    fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,path.basename(frame.name)),Buffer.from(frame.dataUrl.split(',')[1],'base64'));
  }
  frames.push(frame.name);
  return {ok:true};
});
const watchdog=setTimeout(()=>app.exit(2),180000);
app.whenReady().then(async()=>{
  const w=new BrowserWindow({width:1024,height:680,show:false,webPreferences:{
    backgroundThrottling:false,preload:path.join(root,'dist-electron/preload.js'),
    contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const wc=w.webContents, js=q=>wc.executeJavaScript(q).catch(err=>{console.error(q);throw err});
  const load=()=>w.loadFile(path.join(root,process.env.CELSKETCH_BENCH_DIR||'dist','index.html'));
  w.showInactive();
  await load(); await pause(800);
  await js("localStorage.setItem('celsketch_user_prefs',JSON.stringify({performanceMode:'"+mode+"'}))");
  await load(); await pause(600);
  await js("document.querySelector('[data-welcome-new]').click()"); await pause(200);
  for(const [axis,n] of [['width',width],['height',width*9/16]]) {
    await js("(()=>{const el=document.querySelector('[data-new-project-"+axis+"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'"+n+"');el.dispatchEvent(new Event('input',{bubbles:true}))})()");
  }
  await pause(100);
  await js("document.querySelector('[data-new-project-create]').click()"); await pause(600);
  if(!await js("document.querySelector('.scene-title').innerText.includes('"+width+"')"))throw Error('Wrong project size');
  const graphCheck=process.argv.includes('--graph-check');
  const initialLayers=await js("Array.from(document.querySelectorAll('.illustration-shelf .layer-entry'),r=>r.querySelector('.layer-name')?.textContent)");
  if(initialLayers.length!==1||initialLayers[0]!=='Background')throw Error('Expected only Background, got '+JSON.stringify(initialLayers));
  if(!graphCheck&&!process.argv.includes('--illustration')&&!process.argv.includes('--dock-check')){
    await js("document.querySelector('[data-action=layout]').click()");
    await pause(100);
    await js("Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Animação')).click()");
    await pause(450);
  }
  if(recording){
    await js("document.querySelector('.scene-actions button[data-recording]').click()");
    await pause(180);
    await js("document.querySelector('.rec-actions details').open=true; document.querySelector('.rec-actions details button').click()");
    await pause(90);
    await js("document.querySelector('.rec-actions button').click()");
    await pause(250);
  }
  await js("window.stalls=[];new PerformanceObserver(l=>window.stalls.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});void 0");
  if(process.argv.includes('--inspect-sampling')){
    await js(`
      window.rawCount=0;window.highCount=0;window.fullCount=0;
      const drawImage=CanvasRenderingContext2D.prototype.drawImage;
      const fine=document.createElement('canvas');
      fine.width=960;fine.height=540;
      const fineCtx=fine.getContext('2d',{willReadFrequently:true});
      fineCtx.imageSmoothingQuality='high';
      let lastFull,lastRaw,lastHigh;
      function changed(ctx,last){
        const bytes=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data;
        const view=new Uint32Array(bytes.buffer);
        if(last && view.every((v,i)=>v===last[i]))return null;
        return view;
      }
      CanvasRenderingContext2D.prototype.drawImage=function(src,...args){
        const result=drawImage.call(this,src,...args);
        if(this.canvas.width===960 && this.canvas.height===540 && src.width===3840 && src.height===2160){
          const full=changed(src.getContext('2d'),lastFull);
          if(full){lastFull=full;window.fullCount++}
          const raw=changed(this,lastRaw);
          if(raw){lastRaw=raw;window.rawCount++}
          drawImage.call(fineCtx,src,...args);
          const high=changed(fineCtx,lastHigh);
          if(high){lastHigh=high;window.highCount++}
        }
        return result;
      };void 0`);
  }
  const info=await js(`({
    bundle:document.querySelector('script[src]').src.split('/').pop(),dpr:devicePixelRatio,
    canvases:Array.from(document.querySelectorAll('canvas'),c=>[c.className,c.width,c.height]).slice(0,10)
  })`);
  console.log(JSON.stringify({version,...info,electron:process.versions.electron,cpu:os.cpus()[0].model,profile}));
  const memory=()=>app.getAppMetrics().find(m=>m.pid===wc.getOSProcessId()).memory.workingSetSize/1024;
  const ink=()=>js(`Array.from(document.querySelectorAll('.layer-thumbnail'),c=>{
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let n=0;for(let i=3;i<d.length;i+=4)n+=d[i];return n
  }).reduce((a,b)=>a+b,0)`);
  const mouse=(type,x,y)=>wc.sendInputEvent({type,x,y,button:'left',clickCount:1,
    modifiers:(type==='mouseMove'||(type==='mouseDown'&&(process.argv.includes('--quick-brush-check')||process.argv.includes('--curve-check'))))?['leftButtonDown']:[]});
  const draw=async k=>{
    await js(`window.done=new Promise(resolve=>window.addEventListener('pointerup',()=>
      requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))),{once:true,capture:true}));void 0`);
    const grid=process.argv.includes('--grid');
    const x=i=>grid?190+(k%15)*22+Math.round(i/7):180+i*4;
    const y=i=>grid?180+Math.floor(k/15)*18:Math.round(200+((k*37)%60)+30*Math.sin(i/10+k*.4));
    const start=performance.now();
    mouse('mouseDown',x(0),y(0));
    for(let i=0;i<90;i++)mouse('mouseMove',x(i),y(i));
    mouse('mouseUp',x(89),y(89));
    await js('window.done');
    return performance.now()-start;
  };
  function finishCheck() {
    w.destroy();
    app.exit(0);
  }
  if(process.argv.includes('--mixer-check')) {
    await checkMixer({ wc, pause, draw, js, mouse, ink });
    return finishCheck();
  }
  if(process.argv.includes('--colors-check')) {
    await checkColors({ js, pause });
    return finishCheck();
  }
  if(process.argv.includes('--adjustment-check')) {
    await checkAdjustment({ js, pause });
    return finishCheck();
  }
  if(graphCheck) {
    await checkGraph({ js, pause });
    return finishCheck();
  }
  if(process.argv.includes('--ui-check')) {
    await checkUI({ js, pause });
    return finishCheck();
  }
  if(process.argv.includes('--dock-check')) {
    await checkDock({ js, wc, pause, mouse });
    return finishCheck();
  }
  if(process.argv.includes('--smudge-check')) {
    await checkSmudge({ wc, pause, js, draw });
    return finishCheck();
  }
  if(process.argv.includes('--dry-check')) {
    await checkDryBrush({ js, pause, ink, draw });
    return finishCheck();
  }
  if(process.argv.includes('--stamp-check')) {
    await checkStamp({ js, pause, draw, ink });
    return finishCheck();
  }
  if(process.argv.includes('--sumi-check')) {
    await checkSumi({ js, pause, wc, draw, ink });
    return finishCheck();
  }
  if(process.argv.includes('--curve-check')) {
    await checkCurve({ js, pause, wc, mouse, ink, draw });
    return finishCheck();
  }
  if(process.argv.includes('--history-bench')) {
    await benchmarkHistory({ js, count, draw, pause, wc });
    return finishCheck();
  }
  if(process.argv.includes('--history-check')) {
    await checkHistory({ wc, pause, ink, draw, js });
    return finishCheck();
  }
  if(process.argv.includes('--quick-brush-check')) {
    await checkQuickBrush({ ink, js, mouse, pause, wc, w });
    return finishCheck();
  }
  if(process.argv.includes('--update-check')) {
    await checkUpdate({ profile, ipcMain, draw, pause, wc, js, load });
    return finishCheck();
  }
  if(testRec) {
    await checkRecording({ js, pause, getSavedCount: () => saved, draw, profile });
    return finishCheck();
  }
  if(process.argv.includes('--brushes')) {
    await benchmarkBrushes({ js, draw, pause, mouse, memory });
    return finishCheck();
  }
  const blank=await ink();
  for(let k=0;k<5;k++)await draw(k);
  await pause(500);
  const warm=await ink(),before=memory(),times=[];
  let peak=before;
  await js("window.stalls.length=0");
  const start=performance.now();
  for(let k=5;k<count+5;k++){
    times.push(await draw(k));
    peak=Math.max(peak,memory());
  }
  const total=performance.now()-start,after=memory();
  await pause(2000);
  const idle=memory(),end=await ink();
  if(process.argv.includes('--inspect-sampling'))console.log(await js('({fullCount,rawCount,highCount})'));
  const sorted=times.slice().sort((a,b)=>a-b);
  console.log(JSON.stringify({blank,warm,end,before,peak,after,idle,total,width,mode,recording,count,software:process.argv.includes('--software-only'),frames:frames.length,digest:audit?crypto.createHash('sha256').update(sequence.join('')).digest('hex'):undefined,distinct:audit?hashes.size:undefined,stalls:await js("window.stalls.length"),max:sorted[count-1],p50:sorted[count/2-1],p95:sorted[Math.ceil(.95*count)-1],times:times.map(t=>+t.toFixed(1))}));
  if(recording && (frames.length!==count+5||frames.some((name,i)=>!name.endsWith('step_'+String(i+1).padStart(4,'0')+'.jpg'))))throw Error('Capture count/order');
  if(audit&&recording&&hashes.size!==frames.length)throw Error('Repeated captures: '+(frames.length-hashes.size));
  if(!(end>warm && warm>blank))throw Error('Thumbnail validation failed');
  clearTimeout(watchdog);w.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
