// Adapted from ../../thumb-preview.cjs. Only shell IPC is simulated.
const {app, BrowserWindow, ipcMain}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const root=path.resolve(__dirname,'..');
const version=require('../package.json').version;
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
const watchdog=setTimeout(()=>app.exit(2),60000);
app.whenReady().then(async()=>{
  const w=new BrowserWindow({width:1024,height:680,show:false,webPreferences:{
    backgroundThrottling:false,preload:path.join(root,'dist-electron/preload.js'),
    contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const wc=w.webContents, js=q=>wc.executeJavaScript(q);
  const load=()=>w.loadFile(path.join(root,'dist/index.html'));
  w.showInactive();
  await load(); await pause(800);
  await js("localStorage.setItem('studio.workspace',JSON.stringify('animation'))");
  await load(); await pause(600);
  await js("document.querySelector('[data-welcome-new]').click()"); await pause(200);
  await js("document.querySelector('[data-new-project-create]').click()"); await pause(600);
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
    modifiers:type==='mouseMove'?['leftButtonDown']:[]});
  const draw=async k=>{
    await js(`window.done=new Promise(resolve=>window.addEventListener('pointerup',()=>
      requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))),{once:true,capture:true}));void 0`);
    const y=i=>Math.round(250+((k*37)%105)+48*Math.sin(i/10+k*.4));
    const start=performance.now();
    mouse('mouseDown',180,y(0));
    for(let i=0;i<90;i++)mouse('mouseMove',180+i*4,y(i));
    mouse('mouseUp',536,y(89));
    await js('window.done');
    return performance.now()-start;
  };
  const blank=await ink();
  for(let k=0;k<5;k++)await draw(k);
  await pause(500);
  const warm=await ink(),before=memory(),times=[];
  let peak=before;
  const start=performance.now();
  for(let k=5;k<55;k++){
    times.push(await draw(k));
    peak=Math.max(peak,memory());
  }
  const total=performance.now()-start,after=memory();
  await pause(2000);
  const idle=memory(),end=await ink();
  const sorted=times.slice().sort((a,b)=>a-b);
  console.log(JSON.stringify({blank,warm,end,before,peak,after,idle,total,max:sorted[49],p50:sorted[24],p95:sorted[47],times:times.map(t=>+t.toFixed(1))}));
  if(!(end>warm && warm>blank))throw Error('Thumbnail validation failed');
  clearTimeout(watchdog);w.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
