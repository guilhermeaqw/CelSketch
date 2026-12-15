// electron scripts/bench-long45.cjs [path to app.asar or compiled project]
const {app, BrowserWindow, ipcMain}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const root=path.resolve(__dirname,'..');
const target=path.resolve(process.argv.slice(2).find(arg=>!arg.startsWith('--')) || path.join(root,'release-celsketch/win-unpacked/resources/app.asar'));
const version=JSON.parse(fs.readFileSync(path.join(target,'package.json'),'utf8')).version;
if(process.argv.includes('--software-only')) app.disableHardwareAcceleration();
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
const output=path.join(profile,'long.json');
const report={version,target,blocks:[],unresponsive:0};
const save=()=>fs.writeFileSync(output,JSON.stringify(report,null,2));
const fail=error=>{report.error=String(error);save();console.error(error);app.exit(1)};
const watchdog=setTimeout(()=>fail('timeout 95s'),95000);
console.log(version,output);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1280,height:800,useContentSize:true,show:false,
    webPreferences:{preload:path.join(target,'dist-electron/preload.js'),backgroundThrottling:false,
      contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const wc=win.webContents, js=q=>wc.executeJavaScript(q);
  wc.on('render-process-gone',(_,d)=>fail(d.reason));
  win.on('unresponsive',()=>{report.unresponsive++;save()});
  win.showInactive();
  await win.loadFile(path.join(target,'dist/index.html'));
  async function wait(q){
    for(let i=0;i<100;i++){const v=await js(q);if(v)return v;await pause(50)}
    throw Error(q);
  }
  const click=async s=>wait('(()=>{const b=document.querySelector('+JSON.stringify(s)+');if(b){b.click();return true}})()');
  await click('[data-welcome-new]');
  await click('[data-new-project-category=animation]');
  await click('[data-new-project-fixed]');
  await click('[data-new-project-create]');
  await wait("document.querySelector('.scene-title')?.textContent.match(/1920.?.?1080/)?.[0]");
  const rows="document.querySelectorAll('.panel-layers .layer-entry').length";
  await wait(rows+'===1');
  await pause(500);
  const {x,y}=await js(`(()=>{
    const c=document.querySelector('[data-drawing-canvas]'),r=c.getBoundingClientRect();
    window.stalls=[];window.moves=0;
    new PerformanceObserver(l=>stalls.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});
    c.addEventListener('pointermove',e=>{if(e.buttons&1)window.moves++},true);
    return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
  })()`);
  const memory=()=>Math.round(app.getAppMetrics().find(m=>m.pid===wc.getOSProcessId()).memory.workingSetSize/1024);
  const start=performance.now();
  const pick=process.argv.includes('--pick');
  for(let layer=1;layer<=(pick?9:20);layer++){
    if(layer>1)await click('.panel-layers button[title="Nova camada"]');
    await wait(rows+'==='+layer);
    const times=[];
    for(let k=0;k<(pick?60:30);k++){
      await js(`window.done=new Promise(resolve=>document.querySelector('[data-drawing-canvas]').addEventListener('pointerup',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))),{once:true,capture:true}));void 0`);
      const send=(type,i)=>wc.sendInputEvent({type,button:'left',clickCount:1,
        x:x-300+((k*31+layer*7)%180)+i*7,y:pick?y+(layer-5)*31+(k%5)-2:y+(process.argv.includes('--burst')?-150+k*10:-120+k*8)+Math.round(24*Math.sin(i/7+k+layer)),
        modifiers:type==='mouseUp'?[]:['leftButtonDown']});
      const t=performance.now();
      send('mouseDown',0);
      for(let i=1;i<=60;i++){send('mouseMove',i);if(i%10===0 && !process.argv.includes('--burst'))await js('void 0')}
      send('mouseUp',60);
      let timer;
      try {
        await Promise.race([js('window.done'),new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(Error('pointerup/paint timeout '+layer+'/'+k)),3500);
        })]);
      } catch(error) {
        fs.writeFileSync(path.join(profile,'failure.png'),(await wc.capturePage()).toPNG());
        throw error;
      } finally {clearTimeout(timer)}
      times.push(Math.round(performance.now()-t));
      if(times.length>=5 && times.slice(-5).every(ms=>ms>=500))break;
    }
    await wait(`(()=>{const c=document.querySelector('.panel-layers [data-active=true] canvas.layer-thumbnail');
      return c&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v)})()`);
    const stats=await js('(()=>{const m=window.moves;window.moves=0;return {moves:m,longTasks:window.stalls.splice(0)}})()');
    const block={layer,times,...stats,MiB:memory()};
    report.blocks.push(block);save();
    console.log(layer,Math.round(times.reduce((a,b)=>a+b)/times.length),Math.max(...times),block.MiB,stats.moves);
    if(times.length<30 || performance.now()-start>38000)break;
  }
  if(pick){
    await pause(200);
    await js("window.readPixels=()=>{const c=document.querySelector('[data-drawing-canvas]');return c.getContext('2d').getImageData(0,0,c.width,c.height).data};window.initial=readPixels();void 0");
    const samples=[];
    wc.sendInputEvent({type:'keyDown',keyCode:'D'});
    await pause(100);
    for(const id of [5,7,4,8,3,6,2,9,5,7,4,8,3,6,2,9]){
      await js("window.clicked=new Promise(res=>document.querySelector('[data-drawing-canvas]').addEventListener('pointerdown',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>res(true))),{capture:true,once:true}));void 0");
      const t=performance.now();
      for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,button:'left',clickCount:1,x,y:y+(id-5)*31});
      await js('window.clicked');
      const ms=Math.round(performance.now()-t);
      await pause(120);
      const active=await js("Array.from(document.querySelectorAll('.panel-layers .layer-entry')).findIndex(e=>e.matches('[data-active=true]')||e.querySelector('[data-active=true]'))");
      // Compositing a cached band can round by one channel value.
      const delta=await js("(()=>{const b=readPixels();let d=0;for(let i=0;i<b.length;i++)d=Math.max(d,Math.abs(initial[i]-b[i]));return d})()");
      console.log('pick',id,active,ms,delta);
      samples.push({id,active,ms,delta});
    }
    wc.sendInputEvent({type:'keyUp',keyCode:'D'});
    report.samples=samples;save();
    if(samples.some(s=>s.delta>1||s.active!==9-s.id))throw Error('D: selected wrong layer or changed pixels');
  }
  const summarize=blocks=>{
    const t=blocks.flatMap(b=>b.times).sort((a,b)=>a-b);
    return {n:t.length,mean:t.reduce((a,b)=>a+b)/t.length,median:t[Math.floor(t.length/2)],
      p95:t[Math.ceil(t.length*.95)-1],max:t.at(-1),over250:t.filter(v=>v>=250).length,
      maxTask:Math.max(0,...blocks.flatMap(b=>b.longTasks)),MiB:blocks.at(-1).MiB};
  };
  const b=report.blocks;
  if(b.length<2)throw Error('Incomplete session');
  const n=1;
  report.summary={first:summarize(b.slice(0,n)),last:summarize(b.slice(-n)),all:summarize(b),unresponsive:report.unresponsive};
  report.summary.ratio=report.summary.last.mean/report.summary.first.mean; console.log(JSON.stringify(report.summary));save();clearTimeout(watchdog);app.exit(0);
}).catch(fail);
