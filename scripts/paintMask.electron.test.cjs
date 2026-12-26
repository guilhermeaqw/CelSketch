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

async function verify({ store, render, mount, exportImages, DEFAULT_POST_PROCESS, withLayerMasks, scratchCanvases }, profile, distinct) {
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
  // A local destination-in must not clear the rest of the scratch surface.
  const masked=layer('target',null,{maskLayerId:'source'});
  const source=layer('source',null,{visible:false});
  const paintRegion=(target,_,op,mask)=>{
    target.fillStyle=mask?'white':'red';
    target.fillRect(0,0,mask?8:16,16);
  };
  withLayerMasks([masked,source],16,16,paintRegion)(ctx,masked,'source-over');
  const scratch=scratchCanvases.content.getContext('2d');
  const alpha=x=>scratch.getImageData(x,6,1,1).data[3];
  check(alpha(1)===255 && alpha(10)===0,'full mask');
  withLayerMasks([masked,source],16,16,paintRegion,{x:5,y:4,width:7,height:5})(ctx,masked,'source-over');
  check(alpha(1)===255 && alpha(6)===255 && alpha(10)===0,'local mask composite');
  const get=store.getState;
  store.setState({layers,canvasWidth:160,canvasHeight:160,currentFrame:1,totalFrames:1,zoom:1,panX:0,panY:0,
    activeTool:'eraser',eraserSize:26,eraserOpacity:1,usePressure:false,eraserPreset:'sai_pen',
    activeLayerId:'group',selectedLayerIds:['group'],showWelcome:false,undoStack:[],redoStack:[]});
  const images=exportImages();
  await images.preload(layers,1,1,true);
  mount();
  const wait=()=>new Promise(r=>setTimeout(r,160));
  await wait();
  for(let i=0;i<25 && !document.querySelector('canvas[data-drawing-canvas]');i++)await wait();
  const stage=document.querySelector('canvas[data-drawing-canvas]');
  const pixel=()=>Array.from(stage.getContext('2d').getImageData(stage.width/2,stage.height/2,1,1).data);
  const fire=(type,x=0,y=0)=>{
    const rect=stage.getBoundingClientRect();
    stage.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'pen',pointerId:1,isPrimary:true,
      button:0,buttons:type==='pointerup'?0:1,pressure:1,clientX:rect.x+rect.width/2+x,clientY:rect.y+rect.height/2+y}));
  };
  stage.setPointerCapture=()=>{};
  const select=id=>store.setState({activeLayerId:id,selectedLayerIds:[id]});
  select('red');await wait();
  const add=()=>document.querySelector('[aria-label="Criar máscara de camada"]').click();
  add();await wait();
  const mask=get().activeLayerId;
  check(get().layers.find(l=>l.id==='red').maskLayerId===mask && pixel()[0]===255,'create mask '+pixel());
  const paint=async color=>{
    store.setState({activeTool:'brush',activeColor:color,brushSize:32,brushSmoothing:0,activeBrushPreset:'sai_pen',brushOpacity:1});
    await wait();fire('pointerdown',-6);fire('pointermove',6);await wait();
    const live=pixel();fire('pointerup',6);await wait();
    check(String(live)===String(pixel()),'changed on release '+live+' > '+pixel());
  };
  await paint('#000000');
  check(pixel()[2]===255,'black should hide '+pixel());
  await paint('#ffffff');
  check(pixel()[0]===255,'white should restore '+pixel());
  get().undo();await wait();check(pixel()[2]===255,'undo');
  get().redo();await wait();check(pixel()[0]===255,'redo');
  select('red');await wait();
  document.querySelector('.paint-mask-preview').click();await wait();
  check(get().activeLayerId===mask,'edit linked mask');
  get().deleteLayer(mask);await wait();
  check(!get().layers.find(l=>l.id==='red').maskLayerId,'unlink');
  select('red');
  store.setState({activeSelectionPolys:[[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}]]});
  await wait();add();await wait();
  check(pixel()[2]===255,'selection mask '+pixel());
  check(get().layers.find(l=>l.id==='red').frames===layers[1].frames,'destructive edit');
  const fx=layer('fx',null,{adjustment:true,clippingMask:true,effects:{
    filter:{kind:'hsv',value:{h:120,s:0,v:0}},blur:0,curveMid:128,glow:0}});
  const red={...layers[1],parentId:null};
  const resetEffect=async()=>{
    store.setState({layers:[fx,red],activeLayerId:'fx',selectedLayerIds:['fx'],
      activeSelectionPolys:null,undoStack:[],redoStack:[]});
    await wait();
  };
  await resetEffect();
  const erase=async()=>{
    store.setState({activeTool:'eraser',eraserSize:40,eraserOpacity:1});
    await wait();fire('pointerdown',-6);fire('pointermove',6);await wait();
    const live=pixel();fire('pointerup',6);await wait();
    check(live[0]>240 && pixel()[0]>240,'erase effect only '+live+' > '+pixel());
  };
  const corner=()=>stage.getContext('2d').getImageData(stage.width/2+52,stage.height/2,1,1).data;
  check(pixel()[1]>240,'HSV active '+pixel());
  await erase();
  check(corner()[1]>240 && get().activeLayerId==='fx','preserve outside and target');
  get().undo();await wait();check(get().layers.length===2 && pixel()[1]>240,'mask and stroke undo together');
  get().redo();await wait();
  await paint('#000000');
  check(pixel()[1]>240 && get().layers.length===3,'black brush must reveal effect '+pixel());
  await resetEffect();
  await paint('#000000');
  check(corner()[0]>240 && pixel()[1]>240,'brush first reveals only stroke '+corner()+' '+pixel());
  await erase();
  check(get().layers.find(l=>l.id===red.id).frames===red.frames,'source must stay intact');
  const sample=id=>document.querySelector('#'+id+' canvas').getContext('2d').getImageData(0,0,220,38).data;
  const pen=sample('brush'), eraser=sample('eraser');
  let soft=0, delta=0;
  for(let i=0;i<pen.length;i+=4){
    const opacity=pen[i+3]/255;
    if(opacity>.04&&opacity<.85)soft++;
    delta+=Math.abs(opacity-(eraser[i]-65)/(244-65));
  }
  check(soft>200 && delta/(220*38)<.025,'airbrush preview mismatch '+soft+' '+delta);
  const square={id:'solid',tool:'fill',color:'#ff0000',opacity:1,artLayer:'LA',
    points:[{x:60,y:60},{x:100,y:60},{x:100,y:100},{x:60,y:100}]};
  const base=layer('base',null,{frames:{1:[square]}});
  store.setState({layers:[base],activeLayerId:'base',selectedLayerIds:['base'],activeSelectionPolys:null});
  await wait();
  document.querySelector('[aria-label="Ajustes da camada"]').click();await wait();
  document.querySelector('.layer-outline input[type=checkbox]').click();await wait();
  document.querySelector('.layer-adjustments button[type=submit]').click();await wait();
  const effect=()=>get().layers[0].effects?.outline;
  check(effect()?.enabled && effect().width===4,'apply outline');
  const at=(x)=>ctx.getImageData(x,80,1,1).data;
  const output=()=>render(canvas,get().layers,1,160,160,null,false);
  output();
  check(at(57)[3]===255 && at(54)[3]===0 && at(70)[0]===255,'outline thickness');
  get().setLayerEffects('base',{outline:{enabled:true,width:10,color:'#00ff00',blur:2}});
  await wait();output();
  check(at(55)[1]>240 && at(49)[3]>0 && at(49)[3]<255 && at(60)[0]===255,'outline softness & color');
  const toggle=()=>document.querySelector('.layer-actions [aria-label="Contorno externo"]').click();
  toggle();await wait();output();
  check(at(55)[3]===0 && !effect().enabled,'disable outline');
  toggle();await wait();output();
  check(at(55)[1]>240 && effect().width===10 && effect().blur===2,'restore outline');
  const screen=stage.getContext('2d').getImageData(stage.width/2-25,stage.height/2,1,1).data;
  check(screen[1]>240 && screen[0]<40,'stage outline '+screen);
  get().undo();await wait();check(!effect().enabled && base.frames===get().layers[0].frames,'undo outline');
  images.release();
  // Single pen taps must survive replay, even far beyond the old 500px limit.
  store.setState({layers:[layer('wide',null,{frames:{1:[]}})],activeLayerId:'wide',
    selectedLayerIds:['wide'],canvasWidth:2000,canvasHeight:2000,zoom:.35,panX:0,panY:0,
    activeTool:'brush',activeBrushPreset:'sai_pen',activeColor:'#ff0000',usePressure:false});
  const tap=async()=>{
    await wait();fire('pointerdown');fire('pointerup');await wait();
    render(canvas,get().layers,1,2000,2000,null,false);
  };
  const dot=x=>ctx.getImageData(x,1000,1,1).data;
  get().setBrushSize(1600);
  await tap();
  check(dot(340)[0]===255 && dot(340)[3]===255 && dot(40)[3]===0,'1600px single tap '+dot(340)+' '+dot(40));
  store.setState({activeTool:'eraser',eraserPreset:'sai_pen'});
  get().setEraserSize(10000);
  await tap();
  check(dot(340)[3]===0 && dot(1000)[3]===0,'wide eraser tap');
  store.setState({activeTool:'brush',activeBrushPreset:'air_soft'});
  get().setBrushSize(3000);
  await tap();
  check(dot(340)[3]>0 && dot(1000)[3]>dot(340)[3],'large soft tap '+dot(340)+' '+dot(1000));
  get().setTool('curve');
  get().setBrushSize(10);
  store.setState({activeBrushPreset:'sai_pen'});
  await wait();
  const startCurve=async()=>{
    fire('pointerdown',-100,0);fire('pointermove',100,0);fire('pointerup',100,0);
    await wait();
    const handles=document.querySelectorAll('[data-curve-editor] circle');
    check(handles.length===4,'missing curve handles '+handles.length);
    return handles;
  };
  const press=key=>window.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));
  const count=()=>get().layers[0].frames[1].length;
  const initial=count();
  const handles=await startCurve();
  const handle=handles[1];
  handle.setPointerCapture=()=>{};
  const box=handle.getBoundingClientRect();
  for(const type of ['pointerdown','pointermove','pointerup']){
    handle.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:4,button:0,
      clientX:box.x+6,clientY:box.y+6-(type==='pointerdown'?0:80)}));
    await wait();
  }
  press('Enter');await wait();
  const curve=get().layers[0].frames[1].at(-1);
  check(count()===initial+1 && curve.tool==='curve' && curve.points[1].y<curve.points[0].y-150,'curve commit');
  get().undo();await wait();check(count()===initial,'curve undo');
  await startCurve();press('Escape');await wait();check(count()===initial,'curve cancel');
  return 'PASS paint mask, large tips and Bezier edit, commit, undo and cancel';
}

app.whenReady().then(async()=>{
  const source = buildSync({
    stdin:{resolveDir:process.cwd(),contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {BrushStrokeThumbnail} from './src/components/rightpanel/BrushGalleryTab';
      import {IllustrationShelf} from './src/components/IllustrationShelf';
      import {CanvasStage} from './src/components/CanvasStage';
      export {useHarmonyStore as store} from './src/store/useHarmonyStore';
      export {renderFrameToCanvas as render} from './src/utils/frameRenderer';
      export {DEFAULT_POST_PROCESS} from './src/utils/postProcessUtils';
      export {withLayerMasks,scratchCanvases} from './src/utils/frameScratch';
      export {exportImages} from './src/utils/layerResolver';
      export function mount(){
        createRoot(document.body.appendChild(document.createElement('div'))).render(React.createElement(IllustrationShelf));
        for(const tool of ['brush','eraser']){
          const sample=document.body.appendChild(document.createElement('div'));
          sample.id=tool;
          createRoot(sample).render(React.createElement(BrushStrokeThumbnail,{tool,preset:'air_soft',size:22,minRatio:.25,opacity:.75,pressureEnabled:false}));
        }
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
