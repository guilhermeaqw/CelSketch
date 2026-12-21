const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const path=require('node:path');
app.setPath('userData',require('node:fs').mkdtempSync(path.join(app.getPath('temp'),'folder-select-')));

async function verify({store,mount}) {
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d');
  function layer(id,parentId,x,attrs={}) {
    ctx.clearRect(0,0,64,64);
    ctx.fillRect(x,8,10,10);
    const image={tool:'image',id,points:[{x:0,y:0}],imageDataUrl:canvas.toDataURL(),
      imageX:0,imageY:0,imageW:64,imageH:64,opacity:1};
    return {id,name:id,type:'drawing',visible:true,opacity:1,parentId,frames:{1:[image]},...attrs};
  }
  const folder={type:'folder',collapsed:true,frames:{}};
  const layers=[layer('group',null,0,folder),layer('a','group',2,{maskLayerId:'mask'}),
    layer('child','group',0,folder),layer('b','child',20,{locked:true}),
    layer('hidden','child',35,{visible:false}),layer('outside',null,50),layer('mask',null,7)];
  store.setState({layers,canvasWidth:64,canvasHeight:64,currentFrame:1,totalFrames:1,
    activeLayerId:'outside',selectedLayerIds:['outside'],showWelcome:false});
  mount();
  const wait=()=>new Promise(r=>setTimeout(r,50));
  await wait();
  const icon=()=>document.querySelector('[data-move-layer="group"] button[aria-expanded]');
  check(icon(),'folder icon');
  icon().dispatchEvent(new MouseEvent('click',{ctrlKey:true,bubbles:true}));
  for(let i=0;i<30 && !store.getState().activeSelectionPolys?.length;i++)await wait();
  const state=store.getState();
  check(state.layers===layers && state.activeLayerId==='outside','changed target or expanded');
  const boxes=state.activeSelectionPolys?.map(poly=>[Math.min(...poly.map(p=>p.x)),Math.max(...poly.map(p=>p.x))]);
  check(JSON.stringify(boxes)==='[[7,12],[20,30]]','selection '+JSON.stringify(boxes));
  icon().click();await wait();
  check(!store.getState().layers[0].collapsed,'plain click');
  return 'PASS collapsed group, nested and locked drawings, mask, visibility and normal click';
}

app.whenReady().then(async()=>{
  const source=buildSync({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {CanvasStage} from './src/components/CanvasStage';
    import {IllustrationShelf} from './src/components/IllustrationShelf';
    export {useHarmonyStore as store} from './src/store/useHarmonyStore';
    export function mount(){createRoot(document.body.appendChild(document.createElement('div'))).render(
      <><CanvasStage onOpenWheel={()=>{}}/><IllustrationShelf/></>);}
  `},loader:{'.css':'empty'},jsx:'automatic',bundle:true,write:false,format:'iife',globalName:'api',
    define:{'import.meta.url':'location.href','import.meta.env.DEV':'false'}}).outputFiles[0].text;
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,offscreen:true}});
  win.webContents.on('console-message',(_,level,msg)=>{if(level>=3)console.error(msg)});
  await win.loadFile(path.join(__dirname,'../package.json'));
  console.log(await win.webContents.executeJavaScript(source+'\n('+verify+')(api)'));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
