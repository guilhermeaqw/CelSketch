const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const path=require('node:path');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);

async function verify({store,mount,renderStroke}) {
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const get=store.getState;
  const wait=()=>new Promise(r=>setTimeout(r,80));
  const key=(key,options={})=>window.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options}));
  const box=(a,b)=>[{x:a,y:a},{x:b,y:a},{x:b,y:b},{x:a,y:b}];
  const drawing=(id,parentId,attrs={})=>({id,name:id,parentId,type:'drawing',visible:true,opacity:1,
    frames:{1:[{id,tool:'fill',points:box(0,64),opacity:1,color:'#ff0000',artLayer:'LA',size:1}]},...attrs});
  const folder={type:'folder',collapsed:true,frames:{}};
  const layers=[drawing('group',null,folder),drawing('nested','group',folder),
    drawing('a','group',{keyframes:{1:{x:6,y:0,scale:1,rotation:0,opacity:1}}}),
    drawing('b','nested',{celDurations:{1:4}}),drawing('locked','group',{locked:true}),
    drawing('hidden','group',{visible:false}),drawing('mask','group',{paintMask:true}),
    drawing('empty','group',{frames:{}}),drawing('outside',null),drawing('blank',null,folder)];
  const select=(...ids)=>({activeLayerId:ids[0],selectedLayerIds:ids});
  store.setState({layers,canvasWidth:64,canvasHeight:64,currentFrame:1,totalFrames:4,
    ...select('group'),showWelcome:false,undoStack:[],redoStack:[]});
  mount();
  await wait();
  const polys=[box(12,40),box(20,30)];
  store.setState({activeSelectionPolys:polys,activeSelectionPoly:polys[0],activeSelectionInverted:false,
    selectionRevision:(get().selectionRevision??0)+1});
  await wait();
  const history=get().undoStack.length;
  const strokes=i=>get().layers[i].frames[get().currentFrame];
  const canvas=Object.assign(document.createElement('canvas'),{width:64,height:64});
  const ctx=canvas.getContext('2d');
  function alpha(i,x,y) {
    ctx.clearRect(0,0,64,64);
    for(const stroke of strokes(i))renderStroke(ctx,stroke);
    return ctx.getImageData(x,y,1,1).data[3];
  }
  key('Delete');
  key('Delete',{repeat:true});
  key('Delete',{isComposing:true});
  check(get().undoStack.length===history+1 && get().layers.length===layers.length,'one history entry');
  check(strokes(2).length===2 && strokes(3).length===2 && strokes(2)[1].id!==strokes(3)[1].id,'nested targets');
  check(layers.every((l,i)=>i===2||i===3||get().layers[i]===l),'protected layers');
  check(alpha(2,8,15)===0 && alpha(2,16,22)===255 && alpha(3,8,15)===255 && alpha(3,15,15)===0,'pixels and hole');
  get().undo();
  check(strokes(2).length===1 && strokes(3).length===1,'undo');
  get().redo();
  check(strokes(2).length===2 && strokes(3).length===2,'redo');
  get().undo();
  store.setState({...select('a','b')});
  await wait();
  key('Delete');
  check(strokes(2).length===2 && strokes(3).length===2 && strokes(8).length===1,'multiple rows');
  get().undo();
  await wait();
  key('x',{ctrlKey:true});
  check(strokes(3).length===1 && alpha(2,8,15)===0,'cut only active, local coordinates');
  get().undo();
  store.setState({...select('a')});
  await wait();
  key('Backspace');
  check(alpha(2,8,15)===0 && strokes(3).length===1,'single transformed drawing');
  get().undo();
  store.setState(select('blank'));
  await wait();
  const before=get();
  key('Delete');
  check(get().layers===before.layers && get().undoStack===before.undoStack &&
    get().redoStack===before.redoStack,'empty folder preserves history and layers');
  store.setState({...select('group','b'),currentFrame:2,activeSelectionInverted:true,
    selectionRevision:(get().selectionRevision??0)+1});
  await wait();
  document.querySelector('.selection-delete').click();
  check(strokes(3)?.length===2 && layers[3].frames[1].length===1 && get().layers[3].celDurations[1]===1,'held cel split once');
  check(alpha(3,15,15)===255 && alpha(3,8,15)===0,'inverted selection');
  return 'PASS folder Delete, history, Cut, Backspace, inverted held cel and button';
}

app.whenReady().then(async()=>{
  const source=buildSync({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {useEffect} from 'react';
    import {CanvasStage} from './src/components/CanvasStage';
    import {useTimelineSelection} from './src/components/timeline/useTimelineSelection';
    export {renderStroke} from './src/utils/canvasRenderer';
    export {useHarmonyStore as store} from './src/store/useHarmonyStore';
    function Timeline(){
      const {setTimelineFocus}=useTimelineSelection(false,()=>{});
      useEffect(()=>setTimelineFocus('layers'),[]);
      return null;
    }
    export function mount(){createRoot(document.body.appendChild(document.createElement('div'))).render(
      <><Timeline/><CanvasStage onOpenWheel={()=>{}}/></>);}
  `},loader:{'.css':'empty'},jsx:'automatic',bundle:true,write:false,format:'iife',globalName:'api',
    define:{'import.meta.url':'location.href','import.meta.env.DEV':'false'}}).outputFiles[0].text;
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,offscreen:true}});
  win.webContents.on('console-message',(_,level,msg)=>{if(level>=3)console.error(msg)});
  await win.loadFile(path.join(__dirname,'../package.json'));
  console.log(await win.webContents.executeJavaScript(source+'\n('+verify+')(api)'));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
