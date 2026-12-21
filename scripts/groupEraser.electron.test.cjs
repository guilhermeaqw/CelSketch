const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const { mkdtempSync } = require('node:fs');
app.setPath('userData', mkdtempSync(require('node:path').join(app.getPath('temp'), 'folder-test-')));

async function verify({ store, render, mount, exportImages }) {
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
  const fire=type=>{
    const rect=stage.getBoundingClientRect();
    stage.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'pen',pointerId:1,isPrimary:true,
      button:0,buttons:type==='pointerup'?0:1,pressure:1,clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2}));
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
      export {exportImages} from './src/utils/layerResolver';
      export function mount(){
        const host=document.body.appendChild(document.createElement('div'));
        host.style.cssText='position:fixed;inset:0;display:flex';
        createRoot(host).render(React.createElement(CanvasStage,{onOpenWheel:()=>{}}));
      }
    `},loader:{'.css':'empty'},bundle:true,write:false,format:'iife',globalName:'testApi',define:{'import.meta.url':'location.href','import.meta.env.DEV':'false'}
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadFile(require('node:path').join(__dirname,'../package.json'));
  console.log(await win.webContents.executeJavaScript(source+'\n('+verify+')(testApi)'));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
