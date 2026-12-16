// electron scripts/bench-interaction.cjs [path to app.asar or compiled project]
const {app, BrowserWindow, ipcMain}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const root=path.resolve(__dirname,'..');
const target=path.resolve(process.argv.slice(2).find(arg=>!arg.startsWith('--')) || path.join(root,'release-celsketch/win-unpacked/resources/app.asar'));
const version=JSON.parse(fs.readFileSync(path.join(target,'package.json'),'utf8')).version;
if(process.argv.includes('--software-only')) app.disableHardwareAcceleration();
for(const flag of ['enable-gpu-rasterization','enable-accelerated-2d-canvas','disable-renderer-backgrounding'])app.commandLine.appendSwitch(flag);
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'celsketch-perf-'));
app.setPath('userData',profile);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
for(const [key,value] of Object.entries({
  'file:getLaunchFile':null,'file:listRecoveries':[],'file:checkRecovery':{exists:false},
  'app:getInfo':{version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null,'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false,currentVersion:version,latestVersion:version},
  'updater:getLastCheck':null,'window:setDirty':null,'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true},'ref:getBoardState':null,'file:autoSave':{ok:true}
})) ipcMain.handle(key,()=>value);
const fixture=process.env.CEL_TEST_FILE;
const stack=Number(process.argv.find(v=>v.startsWith('--stack='))?.split('=')[1]||0);
async function fixtureBytes(){
  const bytes=fs.readFileSync(fixture);
  if(!stack)return bytes;
  const zip=await require('jszip').loadAsync(bytes);
  const p=JSON.parse(await zip.file('scene.json').async('string'));
  if(process.argv.includes('--post'))p.postProcess={enabled:true,bloomIntensity:0,bloomRadius:14,bloomThreshold:175,chromaticAberration:0,vignette:25,motionBlur:0,motionBlurAngle:0,filmGrain:0};
  const base=p.layers.find(l=>l.frames[1]?.[0]?.points?.length);
  const mark=process.argv.includes('--proof') ? {tool:'brush',preset:'sai_pen',color:'#236789',opacity:1,smoothing:0,minSizeRatio:1,smoothEdges:true} : base.frames[1][0];
  if(process.argv.includes('--proof')){
    p.layers=[{id:'background',name:'Background',type:'drawing',visible:true,locked:false,solo:false,opacity:1,frames:{1:[]}}];
    p.activeLayerId='background';
  }
  for(let i=0;i<stack;i++){
    const strokes=Array.from({length:3},(_,j)=>({...mark,id:'stress-'+i+'-'+j,size:4,points:
      Array.from({length:50},(_,k)=>({x:(.1+.75*((i*17+j*23)%100)/100+.002*k)*p.width,
        y:(.5+.39*Math.sin(i+j)+.04*Math.sin(k/9))*p.height,pressure:.6,elapsedMs:8*k}))}));
    p.layers.push({id:'stress-'+i,name:'Stress '+i,type:'drawing',visible:true,locked:false,solo:false,opacity:process.argv.includes('--proof') ? .1 : .65,frames:{1:strokes}});
  }
  zip.file('scene.json',JSON.stringify(p));
  return zip.generateAsync({type:'nodebuffer'});
}
if(fixture){
  const bytes=fixtureBytes();
  const filePath=path.join(profile,'test.celsketch');
  ipcMain.removeHandler('file:getLaunchFile');
  ipcMain.handle('file:getLaunchFile',()=>filePath);
  ipcMain.handle('file:openProjectByPath',async()=>({filePath,bytes:await bytes}));
}
const output=path.join(profile,'interaction.json');
const report={version,target,blocks:[],unresponsive:0};
const save=()=>fs.writeFileSync(output,JSON.stringify(report,null,2));
const fail=error=>{report.error=String(error);save();console.error(error);app.exit(1)};
const watchdog=setTimeout(()=>fail('timeout'),process.argv.includes('--post')?110000:95000);
console.log(version,output);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1850,height:980,useContentSize:true,show:false,
    webPreferences:{preload:path.join(target,'dist-electron/preload.js'),backgroundThrottling:false,
      contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const wc=win.webContents, js=q=>wc.executeJavaScript(q);
  wc.on('render-process-gone',(_,d)=>fail(d.reason));
  win.on('unresponsive',()=>{report.unresponsive++;save()});
  if(fixture){
    await win.loadFile(path.join(target,'dist/index.html'),{query:{mode:'reference'}});
    await js(`localStorage.setItem('celsketch_user_prefs',JSON.stringify({activeBrushPreset:'node_kuro',activeColor:'${process.argv.includes('--proof')?'#ff00fe':'#141414'}',brushSize:28,brushSmoothing:.42}))`);
  }
  win.showInactive();
  await win.loadFile(path.join(target,'dist/index.html'));
  async function wait(q){
    for(let i=0;i<100;i++){const v=await js(q);if(v)return v;await pause(50)}
    throw Error(q);
  }
  const click=async s=>wait('(()=>{const b=document.querySelector('+JSON.stringify(s)+');if(b){b.click();return true}})()');
  if(!fixture){
  await click('[data-welcome-new]');
  await click('[data-new-project-category=illustration]');
  await click('[data-new-project-fixed]');
  await click('[data-new-project-create]');
  await wait("document.querySelector('.scene-title')?.textContent.match(/1920.?.?1080/)?.[0]");
  }
  const rows="document.querySelectorAll('.panel-layers .layer-entry').length";
  await wait(rows+'>0');
  await pause(stack ? 6500 : 2000);
  await pause(500);
  const {x,y}=await js(`(()=>{
    const c=document.querySelector('[data-drawing-canvas]'),r=c.getBoundingClientRect();
    window.stalls=[];window.moves=0;
    new PerformanceObserver(l=>stalls.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});
    window.addEventListener('pointermove',e=>{if(e.buttons&1)window.moves++},true);
    return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
  })()`);

  console.log(await js("[document.querySelector('.stage-status')?.innerText,document.querySelector('.quick-brush')?.innerText]"));const status=app.getGPUFeatureStatus();
  report.acceleration={canvas:status.canvas??status['2d_canvas'],compositing:status.gpu_compositing,webgl:status.webgl,renderer:(await app.getGPUInfo('basic')).gpuDevice.map(d=>[d.deviceId,d.active])};
  console.log(report.acceleration);
  const gpuPid=process.argv.includes('--memory') ? app.getAppMetrics().find(m=>m.type==='GPU')?.pid : undefined;
  if(gpuPid)console.log('gpu-pid',gpuPid);
  function finish(){
    if(gpuPid){
      if(!app.getAppMetrics().some(m=>m.type==='GPU' && m.pid===gpuPid))return fail('GPU process changed');
      console.log('gpu-complete',gpuPid);
    }
    app.exit(0);
  }
  await js(`(()=>{
    const c=document.querySelector('[data-drawing-canvas]');
    window.releases=[];
    window.addEventListener('pointerup',e=>{
      if(e.pointerId!==91 && ${process.argv.includes('--pen')})return;
      const end=e.timeStamp;
      requestAnimationFrame(()=>requestAnimationFrame(()=>releases.push(performance.now()-end)));
    },true);
    window.frames=[];window.events=[];window.counts={};
    for(const k of ['getImageData','putImageData','drawImage','clearRect','stroke','fill']){
      const proto=CanvasRenderingContext2D.prototype,fn=proto[k];
      proto[k]=function(...a){counts[k]=(counts[k]||0)+1;return fn.apply(this,a)};
    }
    let last=performance.now(), penDown=false;
    window.addEventListener('pointerdown',()=>{penDown=true},true);
    window.addEventListener('pointerup',()=>{penDown=false},true);
    window.inStroke=[];
    function frame(t){
      frames.push(t-last);
      if(penDown){
        inStroke.push(t-last);
        if(t-last>50)performance.mark('pen-gap-'+Math.round(t-last));
      }
      last=t;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    window.addEventListener('pointermove',e=>events.push(performance.now()-e.timeStamp),true);
  })()`);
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
  async function navigate(){
    console.log('navigation',await js(rows),app.getAppMetrics().find(m=>m.type==='GPU')?.pid);
    for(const pan of [false,true]){
      await js('frames=[];events=[];counts={};stalls=[];void 0');
      const start=performance.now(),before=metrics();
      if(pan)wc.sendInputEvent({type:'mouseDown',button:'middle',clickCount:1,x,y});
      for(let i=0;i<(pan?150:40);i++){
        wc.sendInputEvent(pan?{type:'mouseMove',button:'middle',modifiers:['middleButtonDown'],x:x+Math.round(220*Math.sin(i/18)),y:y+Math.round(75*Math.sin(i/7))}:
          {type:'mouseWheel',x,y,deltaX:0,deltaY:i%20<10?100:-100});
        await pause(pan?12:45);
      }
      if(pan)wc.sendInputEvent({type:'mouseUp',button:'middle',clickCount:1,x,y});
      await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      const after=metrics();
      console.log(pan?'pan':'zoom',Math.round(performance.now()-start),Math.round((after[0]-before[0])*1000),after[2],
        await js("JSON.stringify([frames.length,frames.sort((a,b)=>a-b)[Math.floor(frames.length*.95)],Math.max(...frames),counts])"));
      await pause(400);
    }
    finish();
  }
  if(process.argv.includes('--nav')&&!process.argv.includes('--layers'))return navigate();
  if(process.argv.includes('--layers')){
    const count=await js(rows);
    if(count<stack)throw Error("Missing stress layers");
    for(let i=stack?39:0;i<40;i++){
      if(i===39 && process.argv.includes('--adjust')){
        await js("Array.from(document.querySelectorAll('#layer-options button')).find(b=>b.textContent.includes('Nova camada de ajuste')).click()");
        await pause(200);
        wc.sendInputEvent({type:'keyDown',keyCode:'Escape'});
        wc.sendInputEvent({type:'keyUp',keyCode:'Escape'});
        await pause(150);
      }
      await click('.panel-layers [title="Nova camada"]');
      await wait(rows+'>'+ (count+(stack?0:i)+(i===39 && process.argv.includes('--adjust')?1:0)));
      if(process.argv.includes('--proof')) continue;
      send('mouseDown',i*13,true);
      send('mouseMove',i*13+5,true);
      send('mouseUp',i*13+5,false);
      await pause(50);
    }
    console.log('layers',await js(rows));
    if(process.argv.includes('--adjust') && await js(rows)!==count+(stack?2:41))throw Error('Missing adjustment');
    await pause(1500);
    if(process.argv.includes("--nav"))return navigate();
    if(process.argv.includes('--proof')){
      await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'b',code:'KeyB',bubbles:true}))");
      await pause(200);
      const read=()=>js("document.querySelector('[data-drawing-canvas]').toDataURL()");
      const original=await read();
      if(process.argv.includes('--dump-proof'))fs.writeFileSync(path.join(profile,'proof.png'),Buffer.from(original.split(',')[1],'base64'));
      console.log('initial-hash',require('crypto').createHash('sha256').update(original).digest('hex'));
      await run('short',60,60);
      await pause(800);
      if(await read()===original) throw Error('Missing visible stroke');
      wc.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});
      wc.sendInputEvent({type:'keyUp',keyCode:'Z'});
      await pause(800);
      if(await read()!==original)throw Error('Image changed after undo');
      console.log('undo exact');
      finish();return;
    }
    const trace=process.argv.includes('--trace') && require('electron').contentTracing;
    if(trace)await trace.startRecording({included_categories:['devtools.timeline','v8','gpu','cc','blink.user_timing']});
    await run('short',process.argv.includes('--post')?60:300,15);
    for(let i=0;i<(process.argv.includes('--repeat')?3:1);i++)await run('long',650,650);
    await run('short',process.argv.includes('--post')?60:300,15);
    if(trace)console.log('trace',await trace.stopRecording(path.join(profile,'frames.json')));
    if(process.argv.includes('--memory')){
      for(let i=0;i<(process.argv.includes('--retention')?14:4);i++)await run('idle',0);
    }
    finish();return;
  }
  if(process.argv.includes('--compare')){
    await js("window.read=()=>{const c=document.querySelector('[data-drawing-canvas]');return c.getContext('2d').getImageData(0,0,c.width,c.height).data};window.original=read();void 0");
    if(process.argv.includes('--roundtrip')){
      for(const deltaY of [100,100,100,-100,-100,-100]){
        wc.sendInputEvent({type:'mouseWheel',x:x+72,y:y-96,deltaX:0,deltaY});
        await pause(100);
      }
      await pause(350);
      const changed=await js("(()=>{const b=read();let n=0;for(let i=0;i<b.length;i++)if(Math.abs(original[i]-b[i])>2)n++;return n})()");
      console.log('channels differing by >2 after zoom roundtrip',changed);
      if(changed)throw Error('Zoom changed image');
    }
    await run('mark',20,20);
    await pause(400);
    wc.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});
    wc.sendInputEvent({type:'keyUp',keyCode:'Z'});
    await pause(900);
    const delta=await js("(()=>{const b=read();let d=0;for(let i=0;i<b.length;i++)d=Math.max(d,Math.abs(original[i]-b[i]));return d})()");
    console.log('pixel delta after undo',delta);
    if(delta>2)throw Error('Pixel mismatch');
    finish();return;
  }
  if(process.argv.includes('--stress')){
    await run('short',75,15);
    await run('pauseAfterStroke',0);
    await run('waitForIdle',0);
    const c=await js("document.querySelector('[data-drawing-canvas]').toDataURL()");
    console.log('initial',require('crypto').createHash('sha256').update(c).digest('hex'));
    await js('frames=[];counts={};stalls=[];void 0');
    for(let i=0;i<30;i++){
      wc.sendInputEvent({type:'mouseWheel',x,y,deltaX:0,deltaY:i<15?100:-100});
      await pause(35);
    }
    await pause(400);
    console.log('zoom',await js("JSON.stringify([Math.max(...frames),stalls,counts])"));
    finish();return;
  }
  if(process.argv.includes('--ink')){
    await run('long',650,650);
    await run('long',650,650);
    finish();return;
  }
  await run('idle',0);
  await run('hover',200);
  await run('short',process.argv.includes('--post')?60:300,15);
  await run('long',650,650);
  wc.sendInputEvent({type:'keyDown',keyCode:'E'});wc.sendInputEvent({type:'keyUp',keyCode:'E'});
  await run('erase',650,650);
  if(fixture){
    const start=performance.now();
    wc.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});
    wc.sendInputEvent({type:'keyUp',keyCode:'Z'});
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    console.log('undo',Math.round(performance.now()-start));
  }
  clearTimeout(watchdog);finish();
}).catch(fail);
