// Run with electron scripts/qa-pen62.cjs against an existing dist.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'qa-pen62-'));
for(const key of ['userData','sessionData']) app.setPath(key,profile);
for(const flag of ['enable-gpu-rasterization','enable-accelerated-2d-canvas','disable-renderer-backgrounding'])
  app.commandLine.appendSwitch(flag);
app.commandLine.appendSwitch('force-device-scale-factor','1');
const version=require('../package.json').version;
for(const [key,value] of Object.entries({
  'file:getLaunchFile':null,'file:listRecoveries':[],'file:checkRecovery':{exists:false},
  'app:getInfo':{version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null,'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false,currentVersion:version,latestVersion:version},
  'updater:getLastCheck':null,'window:setDirty':null,'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true},'ref:getBoardState':null,'file:autoSave':{ok:true}
})) ipcMain.handle(key,()=>value);

async function exercise(brush){
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
  const errors=[];
  window.addEventListener('error',e=>errors.push(e.message));
  window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
  for(const sel of ['[data-welcome-new]','[data-new-project-category=illustration]',
    '[data-new-project-fixed]','[data-new-project-create]','[data-drawing-canvas]']){
    for(let i=0;!document.querySelector(sel);i++){
      if(i>100)throw Error(sel);
      await sleep(50);
    }
    if(!sel.includes('drawing'))document.querySelector(sel).click();
  }
  await sleep(1100);
  document.querySelector('[title^="Propriedades"]')?.click();
  await sleep(220);
  const label=document.querySelector('.active-brush-sample strong')?.textContent;
  if(!label?.toLowerCase().includes(brush.slice(5)))throw Error(brush+' selected: '+label+' '+document.body.innerText.slice(0,1200)+' '+[...document.querySelectorAll('[title]')].map(e=>e.title).filter(t=>/kuro|pincel|proprie/i.test(t)));
  const c=document.querySelector('[data-drawing-canvas]'),r=c.getBoundingClientRect();
  const x=r.left+r.width/2,y=r.top+r.height/2;
  const snapshot=()=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  const blank=snapshot();
  function pixels(){
    const data=snapshot();
    if(data.length!==blank.length||!c.isConnected)throw Error('Canvas changed');
    let count=0;
    for(let i=0;i<data.length;i+=4)
      if(Math.abs(data[i]-blank[i])+Math.abs(data[i+3]-blank[i+3])>20)count++;
    return count;
  }
  async function stroke(erase){
    const n=1200,gaps=[];
    let low=1,high=0;
    function send(type,i,from){
      const up=type==='pointerup';
      function point(j){
        const pressure=up?0:.52+.44*Math.sin(j/37);
        if(!up){low=Math.min(low,pressure);high=Math.max(high,pressure)}
        return new PointerEvent(type,{pointerType:'pen',pointerId:91,isPrimary:true,
          bubbles:true,cancelable:true,button:type==='pointermove'?-1:0,
          buttons:up?0:erase?32:1,pressure,
          clientX:x+265*Math.sin(j/78),clientY:y+115*Math.sin(j/31)});
      }
      const e=point(i);
      if(type==='pointermove'){
        const batch=Array.from({length:i-from+1},(_,k)=>point(from+k));
        Object.defineProperty(e,'getCoalescedEvents',{value:()=>batch});
      }
      c.dispatchEvent(e);
    }
    const start=await frame();
    let last=start,i=0;
    send('pointerdown',0);
    while(i<n){
      const now=await frame();
      gaps.push(now-last);
      last=now;
      const end=Math.min(n,Math.floor((now-start)/4),i+32);
      if(end>i){send('pointermove',end,i+1);i=end}
    }
    const release=performance.now();
    send('pointerup',n);
    await frame();
    const twoFrames=await frame()-release;
    await sleep(300);
    gaps.sort((a,b)=>a-b);
    if(low>.09||high<.95||gaps.length<30)throw Error('Incomplete stroke');
    return {samples:n,ms:Math.round(release-start),frames:gaps.length,
      p95GapMs:+gaps[Math.ceil(.95*gaps.length)-1].toFixed(1),
      maxGapMs:+gaps.at(-1).toFixed(1),over50:gaps.filter(g=>g>50).length,
      upToTwoFramesMs:+twoFrames.toFixed(1),pixels:pixels()};
  }
  const pen=await stroke(false),eraser=await stroke(true);
  return {brush,label,pen,eraser,errors,pass:!errors.length&&pen.pixels>500&&eraser.pixels<pen.pixels*.95};
}
const report=path.join(profile,'results.json');
const results={version,asset:fs.readFileSync(path.join(root,'dist/index.html'),'utf8').match(/src="([^"]+\.js)"/)?.[1],runs:[]};
function save(){fs.writeFileSync(report,JSON.stringify(results,null,2))}
function fail(e){results.error=String(e);save();console.error(e);app.exit(1)}
app.on('window-all-closed',()=>{});
app.on('child-process-gone',(_,d)=>{if(d.type==='GPU')fail('GPU lost: '+d.reason)});
setTimeout(()=>fail('timeout'),100000);
app.whenReady().then(async()=>{
  console.log(report,version,results.asset);
  for(const brush of ['node_kuro','node_sumi','node_mina','node_trama']){
    const win=new BrowserWindow({show:false,focusable:false,width:1600,height:960,useContentSize:true,
      webPreferences:{offscreen:true,partition:brush,backgroundThrottling:false,sandbox:true,
        contextIsolation:true,nodeIntegration:false,preload:path.join(root,'dist-electron/preload.js')}});
    const wc=win.webContents;
    wc.setFrameRate(60);
    wc.on('render-process-gone',(_,d)=>fail(d.reason));
    wc.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,done)=>done({cancel:true}));
    const html=path.join(root,'dist/index.html');
    await win.loadFile(html,{query:{mode:'reference'}});
    const prefs={activeBrushPreset:brush,brushSize:24,eraserSize:48,usePressure:true};
    await wc.executeJavaScript("localStorage.setItem('celsketch_user_prefs',"+JSON.stringify(JSON.stringify(prefs))+")");
    await win.loadFile(html);
    const run=await wc.executeJavaScript('('+exercise.toString()+')('+JSON.stringify(brush)+')');
    results.runs.push(run);
    console.log(JSON.stringify(run));
    save();
    win.destroy();
  }
  app.exit(results.runs.every(r=>r.pass)?0:1);
}).catch(fail);
