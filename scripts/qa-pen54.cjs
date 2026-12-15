// electron scripts/qa-pen54.cjs [candidate directory or asar]
const {app, BrowserWindow, ipcMain}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const root=path.resolve(__dirname,'..');
const version='1.26.54';
for(const flag of ['enable-gpu-rasterization','enable-accelerated-2d-canvas','disable-renderer-backgrounding'])app.commandLine.appendSwitch(flag);
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'celsketch-perf-'));
app.setPath('userData',profile);

for(const [key,value] of Object.entries({
  'file:getLaunchFile':null,'file:listRecoveries':[],'file:checkRecovery':{exists:false},
  'app:getInfo':{version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null,'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false,currentVersion:version,latestVersion:version},
  'updater:getLastCheck':null,'window:setDirty':null,'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true},'ref:getBoardState':null,'file:autoSave':{ok:true}
})) ipcMain.handle(key,()=>value);
app.setPath('sessionData',profile);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.on('window-all-closed',()=>{});
async function exercise(burst){
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  for(const sel of ['[data-welcome-new]','[data-new-project-category=illustration]',
    '[data-new-project-fixed]','[data-new-project-create]','.panel-layers .layer-entry']){
    for(let i=0;!document.querySelector(sel);i++){
      if(i>120) throw Error(sel);
      await sleep(50);
    }
    if(burst && sel==='[data-new-project-create]'){
      for(const [axis,n] of [['width',3840],['height',2160]]){
        const el=document.querySelector('[data-new-project-'+axis+']');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(n));
        el.dispatchEvent(new Event('input',{bubbles:true}));
        await sleep(80);
      }
    }
    if(sel.startsWith('[')) document.querySelector(sel).click();
  }
  await sleep(1100);
  if(burst&&!document.querySelector('.scene-title').innerText.includes('3840'))throw Error('Not 4K');
  const c=document.querySelector('[data-drawing-canvas]');
  const r=c.getBoundingClientRect(),ctx=c.getContext('2d');
  const x=r.left+r.width/2,y=r.top+r.height/2;
  const snapshot=()=>ctx.getImageData(0,0,c.width,c.height).data;
  const blank=snapshot();
  function difference(){
    const data=snapshot();
    let n=0;
    for(let i=0;i<data.length;i+=4)
      if(Math.abs(data[i]-blank[i])+Math.abs(data[i+3]-blank[i+3])>20)n++;
    return n;
  }
  const stats={pen:[],eraser:[]},pixels=[];
  for(let k=0;k<5;k++){
    const initial=difference();
    for(const mode of ['pen','eraser']){
      const erase=mode==='eraser';
      function send(type,i){
        const up=type==='pointerup';
        const sample=j=>new PointerEvent(type,{pointerType:'pen',pointerId:91,isPrimary:true,
          bubbles:true,cancelable:true,button:up?0:type==='pointerdown'?0:-1,
          buttons:up?0:erase?32:1,pressure:up?0:erase?1:0.15+j/60,
          clientX:x-144+j*6,clientY:y+(k-2)*42});
        const event=sample(i);
        if(burst&&type==='pointermove'){
          const batch=[sample(i-.75),sample(i-.5),sample(i-.25),event];
          Object.defineProperty(event,'getCoalescedEvents',{value:()=>batch});
        }
        c.dispatchEvent(event);
      }
      send('pointerdown',0);
      for(let i=1;i<=48;i++){
        const start=performance.now();
        send('pointermove',i);
        if(k) requestAnimationFrame(()=>stats[mode].push(performance.now()-start));
        await sleep(8);
      }
      send('pointerup',48);
      await sleep(190);
      if(!erase) pixels.push([initial,difference()]);
      else pixels[k].push(difference());
    }
  }
  for(const [mode,t] of Object.entries(stats)){
    t.sort((a,b)=>a-b);
    stats[mode]={n:t.length,p50:t[Math.ceil(t.length*.5)-1],p95:t[Math.ceil(t.length*.95)-1]};
  }
  return {stats,pixels,pass:pixels.every(([a,b,d])=>b>a && d<b) &&
    Object.values(stats).every(s=>s.n===192)};
}
async function run(target,label){
  const read=name=>fs.readFileSync(path.join(target,name),'utf8');
  const v=JSON.parse(read('package.json')).version;
  if(label==='before' && v!==version) throw Error(v);
  console.log(label,v,read('dist/index.html').match(/src="([^"]+\.js)"/)?.[1]);
  const win=new BrowserWindow({show:false,width:1600,height:960,useContentSize:true,
    webPreferences:{offscreen:true,partition:label,backgroundThrottling:false,sandbox:true,
      preload:path.join(target,'dist-electron/preload.js')}});
  const asset=read('dist/index.html').match(/src="([^"]+\.js)"/)[1];
  console.log(require('node:crypto').createHash('sha256').update(read('dist/'+asset)).digest('hex'));
  win.webContents.setFrameRate(60);
  try{
    await win.loadFile(path.join(target,'dist/index.html'));
    const result=await win.webContents.executeJavaScript('('+exercise.toString()+')('+process.argv.includes('--burst')+')');
    console.log(label,JSON.stringify(result));
    return result.pass;
  }finally{win.destroy()}
}
setTimeout(()=>app.exit(2),65000);
app.whenReady().then(async()=>{
  const before=await run(path.resolve(root,'../ill-release-1.26.54/celsketch-app.asar'),'before');
  const after=await run(path.resolve(process.argv.slice(2).find(x=>!x.startsWith('--'))||root),'after');
  app.exit(before && after?0:1);
}).catch(e=>{console.error(e);app.exit(1)});
