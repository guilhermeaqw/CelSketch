const test = require('node:test');
const assert = require('node:assert/strict');
const { drawPreviewBitmap, exposeStageBitmaps } = require('../src/utils/layerBitmapGovernor.ts');

function setup(t) {
  const calls = [];
  const strokes = [{ tool:'brush' }, { tool:'eraser' }];
  const canvas = { width:1200, height:700, getContext:()=>({isContextLost:()=>false}) };
  const entry = { ...canvas, canvas, strokesRef:strokes };
  const key = 'art:1:base:0.25,0,0,0.25,100,50';
  const cache = new Map([[key,entry]]);
  const unmount = exposeStageBitmaps(cache);
  t.after(unmount);
  const ctx = { canvas:{width:500,height:300}, save(){},restore(){},drawImage(...args){calls.push(args)} };
  const draw = (cel=strokes,transform={}) => drawPreviewBitmap(ctx,'art',1,cel,{a:.125,d:.125,b:0,c:0,e:0,f:0,...transform});
  return {canvas,entry,cache,draw,calls,strokes,unmount,key};
}

test('Navigator borrows only the exact committed layer and maps the viewport back into the scene', t=>{
  const {canvas,draw,calls,strokes,unmount}=setup(t);
  assert.equal(draw(),true);
  assert.deepEqual(calls,[[canvas,100,50,1000,600,0,0,500,300]]);
  assert.equal(draw([...strokes]),false);
  unmount();
  assert.equal(draw(),false);
  assert.equal(calls.length,1);
});

test('Navigator replays a cropped, incompatible, lost or recycled surface', t=>{
  const {canvas,entry,draw,cache,key,calls}=setup(t);
  for(const matrix of [{e:51},{f:-26},{b:1},{c:1},{a:.26,d:.26},{a:0,d:0},{e:NaN}])
    assert.equal(draw(undefined,matrix),false);
  entry.checkpoint=true;
  assert.equal(draw(),false);
  entry.checkpoint=false;
  canvas.width=0;
  assert.equal(draw(),false);
  canvas.width=1200;
  canvas.getContext=()=>({isContextLost:()=>true});
  assert.equal(draw(),false);
  canvas.getContext=()=>({});
  cache.delete(key);
  for(const k of ['art:2:base','other:1:base',key+':history','art:1:base:1,0,0,1,NaN,0']){
    cache.set(k,entry);
    assert.equal(draw(),false);
  }
  assert.equal(calls.length,0);
});

test('legacy no-op marks and vector shapes do not force a long pen replay',t=>{
  const {entry,draw,calls}=setup(t);
  entry.strokesRef=[{}, {tool:'line'}, {tool:'fill'}, {tool:'brush',preset:'node_kuro'}];
  assert.equal(draw(entry.strokesRef),true);
  assert.equal(calls.length,1);
});

test('Navigator never borrows a cel that may depend on late image loading',t=>{
  const {entry,draw,calls}=setup(t);
  for(const mark of [{tool:'image'}, {tool:'brush',pressureMapping:{stamp:{}}}, {tool:'brush',preset:'csp_line'}]){
    entry.strokesRef=[mark];
    assert.equal(draw(entry.strokesRef),false);
  }
  assert.equal(calls.length,0);
});

test('borrow a native imported layer only after its assets were verified',t=>{
  const {cache,entry,draw}=setup(t);
  entry.strokesRef=[{tool:'image',imageDataUrl:'local'}];
  entry.assetsVerified=true;
  assert.equal(draw(entry.strokesRef),false);
  cache.clear();
  cache.set('art:1:base',entry);
  const view={a:.5,d:.5};
  assert.equal(draw(entry.strokesRef,view),true);
  entry.assetsVerified=false;
  assert.equal(draw(entry.strokesRef,view),false);
});

test('a transparent layer remains empty under pure smudging, never skip pigment',()=>{
  const {onlyMixesTransparency}=require('../src/utils/strokeAssets.ts');
  const mix={tool:'brush',preset:'blur_smudge'};
  assert.ok(onlyMixesTransparency([mix,{...mix,preset:'blur_drag'}]));
  for (const ink of [{tool:'image'},{tool:'fill'},{...mix,preset:'air_soft'},
    {...mix,pressureMapping:{stamp:{}}},{...mix,tool:'line'}]) {
    assert.equal(onlyMixesTransparency([ink,mix]),false);
  }
});
