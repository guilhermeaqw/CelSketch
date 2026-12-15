const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const root=require('node:path').resolve(__dirname,'..');

function run(store,projectData){
  const get=store.getState;
  const errors=[];
  function check(ok,msg){if(!ok) errors.push(msg)}
  function create(flag){
    get().createNewScene('QA',640,480,24,60,flag);
    return get().activeSceneId;
  }
  const a=create(true);
  check(get().infiniteCanvas===true,'createNewScene(true)');
  const data=projectData(get());
  check(data.infiniteCanvas===true,'projectData');
  const b=create(false);
  get().switchSceneTab(a);
  check(get().infiniteCanvas===true,'switch A');
  get().switchSceneTab(b);
  check(get().infiniteCanvas===false,'switch B');
  get().closeSceneTab(b);
  check(get().activeSceneId===a && get().infiniteCanvas===true,'close B');
  const legacy=structuredClone(data);
  delete legacy.infiniteCanvas;
  get().loadProjectData(legacy,null);
  check(get().infiniteCanvas===false,'legacy');
  get().loadProjectData(JSON.parse(JSON.stringify(data)),null);
  check(get().infiniteCanvas===true,'restore');
  const stroke=(tool,id,x,y)=>({id,tool,artLayer:'LA',swatchId:'sw-black',
    color:'#000000',size:4,opacity:1,smoothing:0,polygonSides:5,
    points:[{x:320,y:240,pressure:1},{x,y,pressure:1}]});
  const snapshot=()=>JSON.stringify([get().canvasWidth,get().canvasHeight,get().layers]);
  for(const tool of 'brush pencil line rectangle ellipse arrow polygon star'.split(' ')){
    create(true);
    get().addStroke(stroke('brush','anchor',330,250));
    const before=snapshot(), depth=get().undoStack.length;
    // addStroke is the commit boundary for a completed gesture.
    get().addStroke(stroke(tool,'outside',-90,550));
    const s=get(), after=snapshot();
    const dx=(s.canvasWidth-640)/2,dy=(s.canvasHeight-480)/2;
    const strokes=s.layers.find(l=>l.id===s.activeLayerId).frames[s.currentFrame];
    const at=(id,x,y)=>strokes.some(t=>t.id===id && t.points[1].x===x+dx && t.points[1].y===y+dy);
    check(dx>=90 && dy>=70 && at('anchor',330,250) && at('outside',-90,550),tool+' symmetric expansion '+dx+','+dy);
    check(s.undoStack.length===depth+1,tool+' history');
    s.undo();
    check(snapshot()===before,tool+' undo');
    get().redo();
    check(snapshot()===after,tool+' redo');
  }
  create(true);
  const arrow=stroke('arrow','head',400,15);
  arrow.size=20;
  arrow.points[0]={x:100,y:15,pressure:1};
  get().addStroke(arrow);
  check(get().canvasHeight>480,'arrowhead crosses edge');
  return errors;
}

setTimeout(()=>app.exit(2),20000);
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{partition:'qa-expand'}});
  await win.loadURL('about:blank');
  const code=buildSync({stdin:{resolveDir:root,contents:`
    import {useHarmonyStore} from './src/store/useHarmonyStore';
    import {projectData} from './src/store/projectData';
    export const test=()=>(${run})(useHarmonyStore,projectData);
  `},bundle:true,write:false,globalName:'qaExpand',define:{'process.env.NODE_ENV':'"production"'}}).outputFiles[0].text;
  const errors=await win.webContents.executeJavaScript(code+'\nqaExpand.test()');
  console.log(errors.length?errors.join('\n'):'PASS qa-expand');
  app.exit(errors.length?1:0);
}).catch(e=>{console.error(e);app.exit(2)});
