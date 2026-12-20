const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const source=buildSync({entryPoints:['src/components/stage/stagePostUpdate.ts'],bundle:true,
  platform:'node',format:'cjs',write:false}).outputFiles[0].text;
const api={exports:{}};
new Function('module','exports',source)(api,api.exports);
const {stagePostUpdate}=api.exports;
function session(){
  const canvas={width:1920,height:1080};
  const scene={activeSceneId:'A',currentFrame:1,activeLayerId:'pen',graphics:{scale:1},
    postProcess:{enabled:true,bloomIntensity:60},layers:[
      {type:'drawing',id:'pen',clippingMask:true,frames:{1:[]}},
      {type:'drawing',id:'base',frames:{1:[]}}
    ]};
  const input={scene,surfaces:{imageTick:1},selection:{},studyView:{},
    gesture:{liquifySessionRef:{}},transformState:{},bucket:{}};
  function append(){
    const stroke={tool:'brush',preset:'sai_pen',size:5,points:[{x:540,y:250,pressure:.7}]};
    const [active,base]=scene.layers;
    scene.layers=[{...active,frames:{1:[...active.frames[1],stroke]}},base];
  }
  return {scene,input,append,draw:(eligible=true)=>stagePostUpdate(canvas,input,eligible)};
}

test('partial projection tracks the release area without narrowing live screen clips',()=>{
  const {scene,input,append}=session();
  scene.symmetryMode='none';
  const surface={width:scene.canvasWidth=1920,height:scene.canvasHeight=1080};
  const step=(draft,clip=true)=>api.exports.finishDraftRect(surface,input,draft,true,!!draft,false,clip);
  const mark=x=>({tool:'brush',preset:'sai_pen',size:5,points:[{x,y:250,pressure:.7}]});
  assert.equal(step(mark(140)),undefined);
  assert.equal(step(mark(420)),undefined);
  append();
  assert.deepEqual(step(null),{x:0,y:128,width:640,height:256});
  step(mark(140));
  append();
  assert.equal(step(null,false),undefined);
  step(mark(420));
  append();
  input.surfaces.imageTick++;
  assert.equal(step(null),undefined);
});

test('only the next local pen mark can reuse a committed post result',()=>{
  const {scene,append,draw}=session();
  const first=draw(), old=scene.layers;
  append();
  const next=draw();
  assert.equal(first.revision,next.previous);
  assert.deepEqual(next.dirty,{x:512,y:128,width:128,height:256});
  scene.layers=old;
  assert.equal(draw().dirty,undefined);
  append();
  append();
  assert.equal(draw().dirty,undefined);
  assert.equal(draw(false),undefined);
  append();
  assert.equal(draw().dirty,undefined);
});

test('scene, filter, image, mask and preview changes invalidate the region',()=>{
  for(const change of [
    s=>s.scene.activeSceneId='B',
    s=>s.scene.postProcess={enabled:true,vignette:40},
    s=>s.input.surfaces.imageTick++,
    s=>s.scene.layers[1]={...s.scene.layers[1],opacity:.5},
    s=>s.scene.layers[0].effects={blur:5},
    s=>s.scene.layers[0].frames[1][0].pressureMapping={stamp:{}},
    s=>s.scene.isPlaying=true,
    s=>s.input.selection.selectionPolys=[[]],
    s=>s.input.transformState.transformActive=true
  ]){
    const s=session();
    s.draw();
    s.append();
    change(s);
    assert.equal(s.draw()?.dirty,undefined,String(change));
  }
});

test('local post commit covers the old preview and final tip; mask edits force full paint', t=>{
  const original=global.Path2D;
  global.Path2D=class { rect(...values){this.bounds=values} };
  t.after(()=>{if(original) global.Path2D=original;else delete global.Path2D});
  const {scene,input,append}=session();
  scene.symmetryMode='none';
  const surface={width:scene.canvasWidth=1920,height:scene.canvasHeight=1080};
  const draft={tool:'brush',preset:'sai_pen',size:5,points:[{x:140,y:250,pressure:.7}]};
  const render=(stroke,seed=false)=>api.exports.finishDraftRegion(surface,input,stroke,true,!!stroke,seed);
  assert.deepEqual(render(draft,true).bounds,[0,128,256,256]);
  const next={...draft,points:[{x:420,y:250,pressure:.7}]};
  assert.deepEqual(render(next).bounds,[0,128,512,256]);
  assert.deepEqual(render(draft).bounds,[0,128,512,256]);
  append();
  // The nib rounds left to 136. With the 9px safety margin, x=127 belongs to tile zero.
  assert.deepEqual(render(null).bounds,[0,128,640,256]);
  render(draft,true);
  append();
  scene.layers=[scene.layers[0],{...scene.layers[1],visible:false}];
  assert.equal(render(null),undefined);
  render(draft);
  append();
  assert.equal(render(null),undefined);
});
