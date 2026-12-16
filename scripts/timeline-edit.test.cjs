const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');

// Load the real store in a private context without a browser or persisted preferences.
function fixture() {
  const window = Object.assign(new EventTarget(), {setTimeout(){}, clearTimeout(){}});
  const context = vm.createContext({window, Image:class {}, crypto:require('node:crypto'),
    console, localStorage:{getItem:()=>null,setItem(){}}});
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const mod = {exports:{}};
    cache.set(file,mod);
    const source = transformSync(fs.readFileSync(file,'utf8'), {loader:'ts',format:'cjs'}).code;
    vm.runInContext('(function(module,require){'+source+'\n})',context,{filename:file})(mod, id =>
      id.startsWith('.') ? load(path.resolve(path.dirname(file),id.endsWith('.ts')?id:id+'.ts')) : require(id));
    return mod.exports;
  }
  const root = path.resolve(__dirname,'../src');
  const store = load(path.join(root,'store/useHarmonyStore.ts')).useHarmonyStore;
  const state = store.getState;
  state().createNewScene('Timeline',640,480,24);
  state().addStroke({id:'ink',tool:'brush',size:3,points:[{x:10,y:10}]});
  return {state,store,window};
}

test('duration, playback range and ink have independent undo and redo steps', () => {
  const {state} = fixture();
  const ink = state().layers;
  const original = state().totalFrames;
  state().setTotalFrames(12);
  state().setPlayRange(3,8);
  state().undo();
  assert.equal(state().layers,ink);
  assert.equal(state().totalFrames,12);
  assert.equal(state().playStart,1);
  state().undo();
  assert.equal(state().totalFrames,original);
  assert.equal(state().layers,ink);
  state().undo();
  assert.notEqual(state().layers,ink);
  state().redo();
  assert.equal(state().layers,ink);
  state().redo();
  assert.equal(state().totalFrames,12);
  state().redo();
  assert.deepEqual([state().playStart,state().playEnd],[3,8]);
});

test('drawing navigation skips blank frames and wraps in both directions', () => {
  const {state, store} = fixture();
  const layer = state().layers.find(item => item.id === state().activeLayerId);
  const ink = layer.frames[1];
  store.setState({layers:[{...layer, frames:{2:ink, 3:[], 8:ink}}], currentFrame:2});
  state().jumpToNextDrawing();
  assert.equal(state().currentFrame,8);
  state().jumpToNextDrawing();
  assert.equal(state().currentFrame,2);
  state().jumpToPrevDrawing();
  assert.equal(state().currentFrame,8);
  state().setCurrentFrame(6);
  state().jumpToPrevDrawing();
  assert.equal(state().currentFrame,2);
});
