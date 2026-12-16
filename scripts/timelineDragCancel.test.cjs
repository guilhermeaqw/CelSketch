// node --test scripts/timelineDragCancel.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {getEventListeners} = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');

// Run the real gesture and history code in memory, without loading user settings.
const host = Object.assign(new EventTarget(), {setTimeout(){}, clearTimeout(){}});
const context = vm.createContext({window:host, Image:class {}, crypto:require('node:crypto'),
  console, localStorage:{getItem:()=>null,setItem(){}}});
const modules = new Map();
function load(file) {
  if (modules.has(file)) return modules.get(file).exports;
  const mod = {exports:{}};
  modules.set(file,mod);
  const code = transformSync(fs.readFileSync(file,'utf8'), {loader:'ts',format:'cjs'}).code;
  vm.runInContext('(function(module,require){'+code+'\n})',context,{filename:file})(mod, id =>
    id.startsWith('.') ? load(path.resolve(path.dirname(file),id.endsWith('.ts')?id:id+'.ts')) : require(id));
  return mod.exports;
}
const src = name => load(path.resolve(__dirname,'../src',name+'.ts'));
const store = src('store/useHarmonyStore').useHarmonyStore;
const state = store.getState;
const {trackTimelineDrag,trackRulerDrag} = src('components/timeline/timelineDrag');
const {frameDeletionTarget} = src('components/timeline/timelineKeyboard');

function drag(kind) {
  state().createNewScene('Timeline',640,480,24);
  const layerId = state().activeLayerId;
  const base = state().layers.find(l=>l.id===layerId);
  const key = {zoom:1,x:10,y:10,rotation:0};
  const layer = kind==='camera'
    ? {...base,type:'camera',frames:{},cameraKeyframes:{1:key,8:{...key,zoom:2}}}
    : {...base,frames:{1:[{id:'ink'}],8:[{id:'neighbour'}]},celDurations:{1:2}};
  store.setState({layers:[layer],totalFrames:12,playStart:1,playEnd:12,timelineCellWidth:20,
    currentFrame:1,isDirty:false,undoStack:[],redoStack:[]});
  let captured=null, preview=null, selection={layerId,start:1,end:1};
  const target=Object.assign(new EventTarget(),{
    getBoundingClientRect:()=>({top:0}),
    setPointerCapture:id=>{captured=id},
    hasPointerCapture:id=>captured===id,
    releasePointerCapture:id=>{assert.equal(id,captured);captured=null}
  });
  const origin={pointerId:11,clientX:10,currentTarget:target};
  const frame=x=>Math.floor(x/20)+1;
  const show=value=>{preview=value};
  const select=(id,f)=>{selection={layerId:id,start:f,end:f}};
  const names=['pointerup','pointercancel','blur','pointermove'];
  const counts=()=>names.map(name=>getEventListeners(host,name).length);
  const before=counts();
  const stop=['camera','move','resize'].includes(kind)
    ? trackTimelineDrag(host,origin,layerId,1,kind,frame,state,show,select)
    : trackRulerDrag(host,origin,kind,frame,state,()=>{},show,()=>show(null));
  assert.equal(captured,11);
  function send(type,pointerId=11,clientX=70) {
    const source=type==='lostpointercapture'?target:host;
    source.dispatchEvent(Object.assign(new Event(type),{pointerId,clientX}));
  }
  function clean() {
    assert.equal(captured,null);
    assert.equal(preview,null);
    assert.deepEqual(counts(),before);
    assert.equal(getEventListeners(target,'lostpointercapture').length,0);
  }
  return {send,stop,clean,selection:()=>selection,preview:()=>preview,layerId};
}

for (const kind of ['move','camera','resize','start','end']) {
  test(kind+' rejects cancel, lost capture, blur and teardown without history',()=>{
    for(const reason of ['pointercancel','lostpointercapture','blur','teardown']){
      const d=drag(kind);
      const initial=state();
      d.send('pointermove');
      const preview=d.preview();
      assert.ok(preview);
      if(kind==='camera'||kind==='move') assert.equal(preview.dragged,true);
      if(kind==='resize') assert.equal(preview.duration,4);
      if(kind==='start'||kind==='end') assert.equal(preview[kind==='start'?0:1],4);
      d.send('pointermove',22,150);
      d.send('pointerup',22,150);
      d.send('pointercancel',22);
      assert.equal(d.preview(),preview);
      if(reason==='teardown') d.stop(); else d.send(reason);
      d.send('pointerup');
      d.clean();
      assert.equal(state(),initial,reason+' changed the store');
      assert.equal(d.selection().start,1);
    }
  });
  test(kind+' commits once on release, undo and redo restore the edit',()=>{
    const d=drag(kind);
    const before=state();
    d.send('pointermove',11,50);
    d.send('pointermove');
    d.send('pointerup');
    d.send('pointerup');
    d.clean();
    assert.equal(state().undoStack.length,1);
    const after=state();
    const layer=after.layers[0];
    if(kind==='resize') assert.equal(layer.celDurations[1],4);
    if(kind==='start') assert.equal(after.playStart,4);
    if(kind==='end') assert.equal(after.playEnd,4);
    state().undo();
    assert.equal(state().layers,before.layers);
    assert.deepEqual([state().playStart,state().playEnd],[1,12]);
    state().redo();
    assert.equal(state().layers,after.layers);
    assert.deepEqual([state().playStart,state().playEnd],[after.playStart,after.playEnd]);
    if(kind==='move'||kind==='camera'){
      const prop=kind==='camera'?'cameraKeyframes':'frames';
      assert.equal(layer[prop][4],before.layers[0][prop][1]);
      assert.equal(layer[prop][1],undefined);
      // A stale hover on another drawing must not override the moved selection.
      const range=frameDeletionTarget('frames',d.selection(),{layerId:d.layerId,frame:8});
      assert.deepEqual([range.start,range.end],[4,4]);
      state().deleteFrameRange(range.layerId,range.start,range.end);
      assert.equal(state().layers[0][prop][4],undefined);
      assert.equal(state().layers[0][prop][8],layer[prop][8]);
      state().undo();
      assert.equal(state().layers[0][prop][4],layer[prop][4]);
    }
  });
}

test('scrub and onion handles ignore other pointers and stop on blur',()=>{
  for(const kind of ['scrub','prev','next']){
    const d=drag(kind);
    state().setCurrentFrame(6);
    const initial=state();
    d.send('pointermove',22);
    d.send('pointerup',22);
    assert.equal(state(),initial);
    d.send('pointermove',11,kind==='next'?150:70);
    const changed=state();
    assert.notEqual(changed,initial);
    d.send('blur');
    d.send('pointermove',11,110);
    assert.equal(state(),changed);
    d.clean();
  }
});
