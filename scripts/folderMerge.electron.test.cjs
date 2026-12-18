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
      imageDataUrl:canvas.toDataURL(),imageX:0,imageY:0,imageW:16,imageH:16}];
  }
  const layer = (id,parentId,props={}) => ({id,name:id,parentId,visible:true,locked:false,
    solo:false,opacity:1,type:'drawing',frames:{},...props});
  const pose = x => ({x,y:0,scale:1,rotation:0,opacity:1});
  const layers = [
    layer('outer',null,{type:'folder'}),
    layer('group','outer',{type:'folder',collapsed:true,opacity:0.6}),
    layer('hidden','group',{visible:false,frames:{1:drawing('green')}}),
    layer('nested','group',{type:'folder',opacity:0.5}),
    layer('red','nested',{frames:{1:drawing('red'),4:[]},holdFrames:true,keyframes:{1:pose(0),3:pose(8)}}),
    layer('blue','group',{frames:{2:drawing('blue')},celDurations:{2:2}}),
    layer('outside',null)
  ];
  const get = store.getState;
  store.setState({layers,canvasWidth:16,canvasHeight:16,currentFrame:1,totalFrames:5,
    activeLayerId:'group',selectedLayerIds:['group'],showWelcome:false,undoStack:[],redoStack:[]});
  const pixels = async () => {
    const images = exportImages();
    await images.preload(get().layers,1,5,true);
    const result = [1,2,3,4,5].map(f=>{
      render(canvas,get().layers,f,16,16,'transparent',false);
      return [...ctx.getImageData(0,0,16,16).data].join(',');
    });
    images.release();
    return result;
  };
  const before = await pixels();
  check(new Set(before).size===4,'expected four distinct exposures');
  mount();
  await new Promise(r=>setTimeout(r,100));
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'e',code:'KeyE',ctrlKey:true,bubbles:true}));
  for(let i=0;i<100 && !get().undoStack.length;i++) await new Promise(r=>setTimeout(r,20));
  const merged = get().layers;
  check(merged.length===3 && merged[1].type==='drawing' && merged[1].parentId==='outer' &&
    merged[2]===layers[6] && get().undoStack.length===1,'Ctrl+E hierarchy');
  check(JSON.stringify(before)===JSON.stringify(await pixels()),'pixel comparison');
  get().undo();
  check(get().layers===layers && get().activeLayerId==='group','undo');
  get().redo();
  check(get().layers===merged,'redo');
  get().undo();
  const pending = get().mergeLayerDown('group');
  store.setState({activeLayerId:'outside'});
  await pending;
  check(get().layers===layers,'stale merge');
  await get().mergeLayerDown('nested');
  check(get().layers.length===6 && get().layers[3].type==='drawing','nested only');
  check(JSON.stringify(before)===JSON.stringify(await pixels()),'nested pixels');
  get().undo();
  const locked = layers.map(l=>l.id==='red'?{...l,locked:true}:l);
  store.setState({layers:locked});
  await get().mergeLayerDown('group');
  check(get().layers===locked,'locked child');
  return 'PASS Ctrl+E, pixels, undo/redo, stale merge, nested folder';
}

app.whenReady().then(async()=>{
  const source = buildSync({
    stdin:{resolveDir:process.cwd(),contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {useEditorKeyboard} from './src/useEditorKeyboard';
      export {useHarmonyStore as store} from './src/store/useHarmonyStore';
      export {renderFrameToCanvas as render} from './src/utils/frameRenderer';
      export {exportImages} from './src/utils/layerResolver';
      function Keyboard(){ useEditorKeyboard({},'animation',true,false,()=>{},()=>{},{},{}); return null }
      export function mount(){createRoot(document.body.appendChild(document.createElement("div"))).render(React.createElement(Keyboard))}
    `},loader:{'.css':'empty'},bundle:true,write:false,format:'iife',globalName:'testApi',define:{'import.meta.url':'location.href','import.meta.env.DEV':'false'}
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadFile(require('node:path').join(__dirname,'../package.json'));
  console.log(await win.webContents.executeJavaScript(source+'\n('+verify+')(testApi)'));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
