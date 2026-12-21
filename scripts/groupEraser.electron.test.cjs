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

async function verify({ store, render, mount, exportImages, DEFAULT_POST_PROCESS }, profile, distinct) {
  const check = (ok, msg) => { if (!ok) throw Error(msg); };
  const canvas = Object.assign(document.createElement('canvas'), {width:16,height:16});
  const ctx = canvas.getContext('2d');
  function drawing(color) {
    ctx.fillStyle = color;
    ctx.fillRect(0,0,16,16);
    return [{id:color,tool:'image',artLayer:'LA',opacity:1,points:[{x:0,y:0}],
      imageDataUrl:canvas.toDataURL(),imageX:0,imageY:0,imageW:160,imageH:160}];
  }
  const layer = (id,parentId,props={}) => ({id,name:id,parentId,visible:true,locked:false,
    solo:false,opacity:1,type:'drawing',frames:{},...props});
  const layers=[layer('group',null,{type:'folder'}),layer('red','group',{frames:{1:drawing('red')}}),
    layer('blue','group',{frames:{1:drawing('blue')}}),layer('outside',null,{frames:{1:drawing('green')}})];
  const get=store.getState;
  store.setState({layers,canvasWidth:160,canvasHeight:160,currentFrame:1,totalFrames:1,zoom:1,panX:0,panY:0,
    activeTool:'eraser',eraserSize:26,eraserOpacity:1,usePressure:false,eraserPreset:'sai_pen',
    activeLayerId:'group',selectedLayerIds:['group'],showWelcome:false,undoStack:[],redoStack:[]});
  const images=exportImages();
  await images.preload(layers,1,1,true);
  mount();
  const wait=()=>new Promise(r=>setTimeout(r,160));
  await wait();
  const stage=document.querySelector('canvas[data-drawing-canvas]');
  const pixel=()=>Array.from(stage.getContext('2d').getImageData(stage.width/2,stage.height/2,1,1).data);
  const fire=(type,x=0,y=0)=>{
    const rect=stage.getBoundingClientRect();
    stage.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'pen',pointerId:1,isPrimary:true,
      button:0,buttons:type==='pointerup'?0:1,pressure:1,clientX:rect.x+rect.width/2+x,clientY:rect.y+rect.height/2+y}));
  };
  stage.setPointerCapture=()=>{};
  for(const ids of [['group'],['red','blue']]){
    store.setState({activeLayerId:ids[0],selectedLayerIds:ids,activeTool:'brush'});
    await wait();
    fire('pointerdown');fire('pointerup');await wait();
    check(get().layers===layers && !get().undoStack.length,'drawing allowed');
    store.setState({activeTool:'eraser'});
    await wait();
    const before=pixel();
    fire('pointerdown');await wait();
    const live=pixel();
    fire('pointerup');await wait();
    const after=pixel();
    check(before[0]===255 && live[1]===128 && String(after)===String(live),JSON.stringify({before,live,after}));
    check(get().undoStack.length===1 && get().layers[3]===layers[3],'unexpected history');
    get().undo();await wait();check(String(pixel())===String(before),'undo');
    get().redo();await wait();check(String(pixel())===String(after),'redo');
    get().undo();await wait();
  }
  store.setState({layers:[layers[0],layers[1],layers[3]],activeLayerId:'group',selectedLayerIds:['group']});
  await wait();
  fire('pointerdown'); await wait(); fire('pointerup'); await wait();
  check(pixel()[1]===128 && get().layers[1].frames[1].length===2,'sole editable layer');
  get().undo();await wait();
  const next=()=>new Promise(r=>requestAnimationFrame(r));
  const measure=async action=>{
    await next();
    const start=performance.now();
    action();
    await next();
    return Math.round(performance.now()-start);
  };
  for (const enabled of [false,true]) {
    const stack=[layer('folder',null,{type:'folder'})];
    for(let i=0;i<15;i++) {
      const marks=drawing(i===14?'green':'red');
      Object.assign(marks[0],{imageW:2184,imageH:1920});
      if (profile && i<14) for(let j=0;j<48;j++) {
        marks.push({id:i+'-'+j,tool:'brush',preset:'sai_pen',color:'#ff0000',size:12,
          artLayer:'LA',smoothEdges:true,opacity:1,points:Array.from({length:96},(_,k)=>({
            x:100+(distinct?i*4:0)+(j%8)*257+k*1.5,y:120+Math.floor(j/8)*310+Math.sin(k*.12)*65,pressure:.75
          }))});
      }
      stack.push(layer('ink'+i,i===14?null:'folder',{frames:{1:marks},
        maskLayerId:i<4?'ink'+(i+4):undefined}));
    }
    await images.preload(stack,1,1,true);
    store.setState({layers:stack, canvasWidth:2184,canvasHeight:1920,zoom:.9036,
      activeLayerId:'ink0',selectedLayerIds:['ink0'],eraserSize:60,
      postProcess:{...DEFAULT_POST_PROCESS,enabled,vignette:enabled?70:0}});
    await wait();
    if (profile && !enabled) {
      const zoom=[];
      for (const z of [.42,.46,.34,.48,.52,.9036]) zoom.push(await measure(()=>store.setState({zoom:z})));
      console.log(JSON.stringify({zoom}));
    }
    const select=await measure(()=>get().setActiveLayer('folder'));
    await wait();
    const poly=[{x:1050,y:900},{x:1250,y:900},{x:1250,y:1100},{x:1050,y:1100}];
    const clipped=profile || enabled;
    store.setState({activeSelectionPoly:clipped?poly:null,activeSelectionPolys:clipped?[poly]:null,
      activeSelectionInverted:false,selectionRevision:(get().selectionRevision??0)+1});
    await wait();
    if(profile && !enabled) {
      const folderZoom=[];
      for (const z of [.42,.46,.34,.48,.52,.9036]) folderZoom.push(await measure(()=>store.setState({zoom:z})));
      console.log(JSON.stringify({folderZoom}));
    }
    const start=pixel();
    const down=await measure(()=>fire('pointerdown'));
    const moves=[];
    for(let i=0;i<(profile?14:4);i++) {
      moves.push(await measure(()=>{for(let j=0;j<8;j++)fire('pointermove',Math.sin((8*i+j)/25)*100,0);}));
    }
    await wait();
    const live=pixel();
    const outside=stage.getContext('2d').getImageData(stage.width/2-75,stage.height/2,1,1).data;
    if(profile) check(outside[0]>outside[1],'escaped clip');
    const up=await measure(()=>fire('pointerup'));
    await wait();
    check(!!get().layers.find(l=>l.id==='ink0').frames[1].at(-1).clipPolys?.length===clipped,'selection state');
    const end=pixel();
    check(start[0]>start[1] && end[1]>end[0] && String(live)===String(end),JSON.stringify({enabled,start,live,end}));
    if(profile) console.log(JSON.stringify({enabled,select,down,median:moves.sort((a,b)=>a-b)[7],max:Math.max(...moves),up}));
    get().undo();await wait();check(String(pixel())===String(start),'undo with masks');
  }
  if(profile && distinct){
    const base=get().layers;
    const stack=[layer('curve',null,{adjustment:true,effects:{curveMid:100}}),...base];
    for(let i=0;i<10;i++)stack.push(layer('another'+i,null,{frames:{1:drawing('blue')}}));
    store.setState({layers:stack,zoom:.3415,postProcess:{...DEFAULT_POST_PROCESS,enabled:false}});
    await wait();
    const adjustedZoom=[];
    for(const zoom of [.3105,.3415,.3757,.3415,.3105]) adjustedZoom.push(await measure(()=>store.setState({zoom})));
    check(pixel()[0]>pixel()[1],'lost artwork on adjusted zoom');
    console.log(JSON.stringify({layers:stack.length,adjustedZoom}));
  }
  images.release();
  return 'PASS folder and multiple layers: paint blocked, live pixels, release, undo and redo';
}

app.whenReady().then(async()=>{
  const source = buildSync({
    stdin:{resolveDir:process.cwd(),contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {CanvasStage} from './src/components/CanvasStage';
      export {useHarmonyStore as store} from './src/store/useHarmonyStore';
      export {renderFrameToCanvas as render} from './src/utils/frameRenderer';
      export {DEFAULT_POST_PROCESS} from './src/utils/postProcessUtils';
      export {exportImages} from './src/utils/layerResolver';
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
  setTimeout(()=>app.exit(2),35000);
  await win.loadFile(require('node:path').join(__dirname,'../package.json'));
  console.log(await win.webContents.executeJavaScript(source+'\n('+verify+')(testApi,'+!!process.env.CS_PROFILE_GROUP+','+!!process.env.CS_DISTINCT_INK+')'));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
