const { app, BrowserWindow } = require('electron');
// A closed runner must not leave an Electron error dialog on the desktop.
for (const stream of [process.stdout,process.stderr]) stream?.on('error', error=>{
  if (error.code==='EPIPE') process.exit(1);
  else throw error;
});
const { buildSync } = require('esbuild');
const { mkdtempSync } = require('node:fs');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.setPath('userData', mkdtempSync(require('node:path').join(app.getPath('temp'), 'folder-test-')));

// CS_PROJECT is read only. Never emit artwork or paths into the timing report.
async function verify({store,mount,unpack,preload},data,index,duration){
  const scene=await unpack({bytes:Uint8Array.from(atob(data),c=>c.charCodeAt(0))});
  const {layers,width,height}=scene;
  const active=layers[index];
  if(!active||active.type!=='drawing'||active.adjustment||active.locked||!active.visible)throw Error('Choose an editable drawing');
  await preload(layers,1,1);
  const get=store.getState;
  store.setState({layers,currentFrame:1,totalFrames:scene.totalFrames,panX:0,panY:0,usePressure:false,showWelcome:false,
    canvasWidth:width,canvasHeight:height,zoom:.9083,activeTool:'brush',activeBrushPreset:'fio_ink',brushSize:11,
    brushOpacity:1,brushSmoothing:93,activeColor:'#ff00cc',activeLayerId:active.id,selectedLayerIds:[active.id],
    layerPaper:scene.layerPaper,postProcess:scene.postProcess});
  mount();
  const wait=()=>new Promise(r=>setTimeout(r,500));
  await wait();await wait();
  const stage=document.querySelector('canvas[data-drawing-canvas]');
  const fire=(type,x=0,y=0)=>{
    const rect=stage.getBoundingClientRect();
    stage.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'mouse',pointerId:1,isPrimary:true,
      button:0,buttons:type==='pointerup'?0:1,pressure:1,clientX:rect.x+rect.width/2+x,clientY:rect.y+rect.height/2+y}));
  };
  stage.setPointerCapture=()=>{};
  const next=()=>new Promise(r=>requestAnimationFrame(r));
  const stats=v=>{v.sort((a,b)=>a-b);return [v[v.length>>1],v[Math.floor(v.length*.95)],v[v.length-1]].map(n=>+n.toFixed(2))};

  const pixels=()=>{
    const buffer=new Uint32Array(stage.getContext('2d').getImageData(0,0,stage.width,stage.height).data.buffer);
    let h=0;for(const p of buffer)h=Math.imul(h^p,16777619);return h;
  };
  const initial=pixels(),report=[];
  for(let i=0;i<(duration?1:4);i++){
    await wait();await next();
    const start=performance.now();
    fire('pointerdown',-90,-40+i*20);
    await next();
    const first=performance.now()-start;
    const move=[];
    let sample=0;
    for(let j=1;duration?performance.now()-start<duration:j<=18;j++){
      sample=duration?9-9*Math.cos(j/9):j;
      const t=performance.now();
      fire('pointermove',-90+sample*10,-40+i*20+Math.sin(sample*.5)*22);
      await next();move.push(performance.now()-t);
    }
    const up=performance.now();
    fire('pointerup',-90+sample*10,-40+i*20+Math.sin(sample*.5)*22);
    await next();
    report.push({first:Math.round(first),samples:move.length,slow:move.filter(ms=>ms>1000/60).length,move:stats(move),up:Math.round(performance.now()-up)});
  }
  await wait();
  const end=pixels();
  store.setState({zoom:.75});await wait();
  store.setState({zoom:.9083});await wait();
  const redraw=pixels();
  const ink=get().layers.find(l=>l.id===active.id).frames[1].slice(-4);
  const inkHash=ink.flatMap(s=>s.points).reduce((h,p)=>Math.imul(h^Math.round(100*p.x+100000*p.y),16777619),0);
  if(initial===end||get().layers===layers)throw Error('No visible mark');
  return {width,height,count:layers.length,initial,end,redraw,inkHash,report};
}
app.whenReady().then(async()=>{
  const source = buildSync({
    stdin:{resolveDir:process.env.CS_BENCH_ROOT || process.cwd(),contents:`
      export {unpackProjectPayload as unpack} from './src/utils/projectCodec';
      export {preloadFrameImages as preload} from './src/utils/canvasRenderer';
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {CanvasStage} from './src/components/CanvasStage';
      export {useHarmonyStore as store} from './src/store/useHarmonyStore';
      export {DEFAULT_POST_PROCESS} from './src/utils/postProcessUtils';
      export function mount(){
        const host=document.body.appendChild(document.createElement('div'));
        host.style.cssText='position:fixed;inset:0;display:flex';
        createRoot(host).render(React.createElement(CanvasStage,{onOpenWheel:()=>{}}));
      }
    `},loader:{'.css':'empty'},jsx:'automatic',bundle:true,write:false,format:'iife',globalName:'testApi',define:{'import.meta.url':'location.href','import.meta.env.DEV':'false'}
  }).outputFiles[0].text;
  const size = process.env.CS_SMALL_VIEW ? {width:800,height:600} : {width:1920,height:1080};
  const win = new BrowserWindow({...size,show:false,webPreferences:{backgroundThrottling:false,offscreen:true}});
  win.webContents.on('console-message',(_,level,msg)=>{if(msg.includes('Maximum update depth')){console.error('update loop');app.exit(1)} else if(level>=3 || msg.startsWith('{'))console.log(msg)});
  win.webContents.setFrameRate(120);
  setTimeout(()=>app.exit(2),100000);
  await win.loadFile(require('node:path').join(__dirname,'../package.json'));
  const data=require('fs').readFileSync(process.env.CS_PROJECT).toString('base64');
  const result=await win.webContents.executeJavaScript(source+'\n('+verify+')(testApi,'+JSON.stringify(data)+','+Number(process.env.CS_LAYER)+','+Number(process.env.CS_DURATION_MS||0)+')');
  console.log(JSON.stringify(result));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
