const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const root=require('node:path').resolve(__dirname,'..');

function run(store,projectData,hasTransparentPaper){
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
  const snapshot=()=>{
    const s=get();
    return JSON.stringify([s.infiniteCanvas,s.canvasWidth,s.canvasHeight,s.layers]);
  };
  function checkDrawing(label,expected){
    const s=get();
    const strokes=s.layers.find(l=>l.id===s.activeLayerId)?.frames[s.currentFrame]??[];
    check(s.infiniteCanvas===true,label+' infiniteCanvas');
    check(s.canvasWidth===640 && s.canvasHeight===480,
      label+' expected 640x480, got '+s.canvasWidth+'x'+s.canvasHeight);
    check(strokes.length===expected.length,label+' stroke count');
    for(const {id,points} of expected){
      const actual=strokes.find(t=>t.id===id)?.points;
      check(actual?.length===points.length && points.every(({x,y},i)=>
        actual[i]?.x===x && actual[i]?.y===y),label+' missing or displaced '+id);
    }
  }
  for(const tool of 'brush pencil line rectangle ellipse arrow polygon star'.split(' ')){
    create(true);
    const outside=stroke(tool,'outside',920.5,-175.25);
    outside.points[0]={x:710,y:-60,pressure:1};
    const gestures=[stroke('brush','anchor',330,250),stroke(tool,'crossing',-90,550),outside];
    const history=[snapshot()];
    const depth=get().undoStack.length;
    for(const [i,gesture] of gestures.entries()){
      // Keep expected coordinates independent of any in-place store mutations.
      get().addStroke(structuredClone(gesture));
      checkDrawing(tool+' '+gesture.id,gestures.slice(0,i+1));
      check(get().undoStack.length===depth+i+1,tool+' history '+gesture.id);
      history.push(snapshot());
    }
    for(let i=gestures.length-1;i>=0;i--){
      get().undo();
      check(snapshot()===history[i],tool+' undo '+gestures[i].id);
    }
    for(let i=0;i<gestures.length;i++){
      get().redo();
      check(snapshot()===history[i+1],tool+' redo '+gestures[i].id);
    }
  }
  create(true);
  const arrow=stroke('arrow','head',400,15);
  arrow.size=20;
  arrow.points[0]={x:100,y:15,pressure:1};
  get().addStroke(structuredClone(arrow));
  checkDrawing('arrowhead crosses edge',[arrow]);
  const drawing=snapshot();
  for(const zoom of [16,0.005,1]){
    get().setZoom(zoom);
    check(get().zoom===zoom,'expected zoom '+zoom+', got '+get().zoom);
    check(snapshot()===drawing,'zoom '+zoom+' changed drawing');
  }
  const remote=get().activeSceneId;
  get().setPan(-75000,82000);
  get().setZoom(32);
  const normal=create(false);
  check(get().zoom<=8 && get().panX===0,'finite view isolated');
  get().switchSceneTab(remote);
  check(get().zoom===32 && get().panX===-75000 && get().panY===82000,'infinite view restored');
  get().switchSceneTab(normal);
  check(get().zoom<=8 && get().panX===0,'finite view restored');
  check(get().layers.length===1 && get().layers[0].background && !hasTransparentPaper(get()),'new background');
  get().deleteLayer(get().activeLayerId);
  check(hasTransparentPaper(get()),'delete background');
  get().undo();
  check(!hasTransparentPaper(get()),'restore paper');
  get().redo();
  const clear=JSON.parse(JSON.stringify(projectData(get())));
  get().loadProjectData(clear,null);
  check(hasTransparentPaper(get()),'saved transparency');
  delete clear.layerPaper;
  get().loadProjectData(clear,null);
  check(!hasTransparentPaper(get()),'legacy paper');
  return errors;
}

setTimeout(()=>app.exit(2),20000);
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{partition:'qa-expand'}});
  await win.loadFile(require('node:path').join(root,'index.html'));
  const code=buildSync({stdin:{resolveDir:root,contents:`
    import {useHarmonyStore} from './src/store/useHarmonyStore';
    import {projectData} from './src/store/projectData';
    import {hasTransparentPaper} from './src/utils/canvasPaper';
    export const test=()=>(${run})(useHarmonyStore,projectData,hasTransparentPaper);
  `},bundle:true,write:false,globalName:'qaExpand',define:{'process.env.NODE_ENV':'"production"'}}).outputFiles[0].text;
  const errors=await win.webContents.executeJavaScript(code+'\n(()=>{try{return qaExpand.test()}catch(e){return [String(e),e.stack]}})()');
  console.log(errors.length?errors.join('\n'):'PASS qa-expand');
  app.exit(errors.length?1:0);
}).catch(e=>{console.error(e);app.exit(2)});
