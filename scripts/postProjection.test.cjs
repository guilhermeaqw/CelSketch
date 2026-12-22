const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {transformSync}=require('esbuild');
const {runInNewContext}=require('node:vm');
const source=readFileSync(require.resolve('../src/components/stage/postProjection.ts'),'utf8');
const loaded={exports:{}};
runInNewContext(transformSync(source,{loader:'ts',format:'cjs'}).code,{
  module:loaded,require:()=>({hasActivePostProcess:post=>post.enabled,bandAssetsReady:l=>!l.missing,isLayerEffectivelyVisible:l=>!!l.visible})
});

test('post processing reuses only stable artwork and invalidates after overlays and recovery',()=>{
  let paints=0, copies=0, restore;
  const surface={width:100,height:80,getContext:()=>({}),addEventListener:(_,cb)=>restore=cb};
  const ctx={save(){},beginPath(){},rect(){},clip(){},drawImage(c){assert.equal(c,surface);copies++},restore(){}};
  const scene={layers:[],canvasWidth:100,canvasHeight:80,currentFrame:1,onionSkin:false,postProcess:{enabled:true}};
  const inputs={scene,surfaces:{postProcessCanvasRef:{current:surface}},selection:{},transformState:{},
    gesture:{liquifySessionRef:{}},bucket:{},studyView:{}};
  function draw(draft=null,snapshot){
    loaded.exports.paintWithPostProjection(()=>({composed:true,id:++paints}),inputs,ctx,[],false,draft,snapshot);
  }
  draw();
  Object.assign(scene,{activeLayerId:"folder",panX:30,zoom:2,rotation:45,onionPrev:4,onionNext:3});
  draw();
  assert.equal(paints,1);
  assert.equal(copies,1);
  for(const patch of [{layers:[]},{currentFrame:2},{onionSkin:true},{onionPrev:5},{onionNext:1},{postProcess:{enabled:true}}]){
    Object.assign(scene,patch);
    const previous=paints;
    draw();
    assert.equal(paints,previous+1);
  }
  restore();
  draw();
  draw({});
  draw();
  draw(null,()=>{});
  draw();
  assert.equal(paints,12);
  assert.equal(copies,1);
});

test('post surface is borrowed only for the current scene without onion frames',()=>{
  const {paintWithPostProjection,borrowPost,exposePost}=loaded.exports;
  const surface={width:100,height:80,getContext:()=>({}),addEventListener(){}};
  const scene={activeSceneId:'a',layers:[],canvasWidth:100,canvasHeight:80,currentFrame:1,postProcess:{enabled:true}};
  const inputs={scene,surfaces:{postProcessCanvasRef:{current:surface}},selection:{},transformState:{},
    gesture:{liquifySessionRef:{}},bucket:{},studyView:{}};
  const release=exposePost(inputs.surfaces.postProcessCanvasRef);
  const draw=onion=>paintWithPostProjection(()=>({composed:true}),inputs,{},[],false,null,undefined,onion);
  draw(false);
  assert.equal(borrowPost(scene),surface);
  for (const change of [{activeSceneId:'b'},{currentFrame:2},{layers:[]},{postProcess:{enabled:true}}])
    assert.equal(borrowPost({...scene,...change}),undefined);
  scene.transparentPaper=true;
  scene.canvasWidth=surface.width=3840;
  scene.canvasHeight=surface.height=2160;
  draw(false);
  assert.equal(borrowPost(scene),surface);
  scene.onionSkin=true;
  draw(true);
  assert.equal(borrowPost(scene),undefined);
  release();
});

test('isolated post layer is reused for zoom and Navigator only with a matching revision',()=>{
  const {paintWithPostProjection,borrowPost,exposePost}=loaded.exports;
  const canvas={width:400,height:200,getContext:()=>({}),addEventListener(){}};
  const ref={current:canvas};
  const release=exposePost(ref);
  const layer={visible:true,adjustment:true,postProcess:{enabled:true}};
  const scene={layers:[layer],currentFrame:1,canvasWidth:400,canvasHeight:200,postProcess:{enabled:false}};
  const args={scene,surfaces:{postProcessCanvasRef:ref},selection:{},transformState:{},gesture:{liquifySessionRef:{}},bucket:{},studyView:{}};
  let count=0;
  const ctx={save(){},restore(){},drawImage(){},rect(){},clip(){},beginPath(){}};
  const draw=()=>paintWithPostProjection(()=>{count++;return {composed:true}},args,ctx,[],false,null,undefined,false);
  draw();
  scene.zoom=.25;
  draw();
  assert.equal(count,1);
  assert.equal(borrowPost(scene),canvas);
  scene.layers=[{...layer,opacity:.45}];
  assert.equal(borrowPost(scene),undefined);
  draw();
  assert.equal(count,2);
  scene.cameraViewMode=true;
  draw();
  assert.equal(borrowPost(scene),undefined);
  release();
});

test('zoom with selection reuses a complete tonal or blur stack, never an incomplete one',()=>{
  const {paintWithPostProjection,hasPostLayer}=loaded.exports;
  for (const effects of [undefined,{blur:0,curveMid:128},{blur:3},{curveMid:90},{curvePoints:[{}]}]) {
    const layer={visible:true,adjustment:true,effects};
    assert.equal(hasPostLayer([{...layer,clippingMask:true}]),false);
    const canvas={width:2184,height:1920,getContext:()=>({}),addEventListener(){}};
    const scene={layers:[layer],currentFrame:1,canvasWidth:2184,canvasHeight:1920,postProcess:{enabled:false}};
    const inputs={scene,surfaces:{postProcessCanvasRef:{current:canvas}},selection:{selectionPolys:[[{}]]},
      transformState:{},gesture:{liquifySessionRef:{}},bucket:{},studyView:{}};
    const ctx={save(){},restore(){},drawImage(){},rect(){},clip(){},beginPath(){}};
    let count=0;
    const draw=(partial=false)=>paintWithPostProjection(()=>{
      count++;return {composed:true,partialSurface:partial};
    },inputs,ctx,[],false,null,undefined,false);
    draw();
    scene.zoom=.3105;
    draw();
    assert.equal(count,1);
    scene.layers=[{...layer,opacity:.7}];
    draw(true);draw();draw();
    assert.equal(count,3);
    scene.hsvPreview={};
    draw();draw();
    assert.equal(count,5);
  }
});

test('hidden missing assets do not block Navigator except when they contribute a mask',()=>{
  const {projectionReady}=loaded.exports;
  const hidden={id:'unloaded',visible:false,missing:true};
  const art={id:'painting',visible:true};
  assert.equal(projectionReady([hidden,art],1),true);
  assert.equal(projectionReady([hidden,{...art,maskLayerId:hidden.id}],1),false);
  assert.equal(projectionReady([{...hidden,visible:true},art],1),false);
});
