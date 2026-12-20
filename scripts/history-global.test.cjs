const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const {
  HISTORY_BYTES, HISTORY_GLOBAL_BYTES, pushHistory, tabHistoryBytes, trimGlobalHistory, moveHistory
} = require('../src/store/historyBudget.ts');

const MiB = 1024 * 1024;
// One snapshot whose payload differs from its neighbours by ~2 MiB estimated
// (1M chars at 2 bytes each), like replacing an imported image.
const payload = 'x'.repeat(MiB);
function snapshot(tag) {
  return { layers: [{ id: 'ink', frames: { 1: [{ imageDataUrl: payload + tag }] } }] };
}
function stack(tag, entries) {
  return Array.from({ length: entries }, (_, i) => snapshot(tag + ':' + i));
}
function tab(id, undoStack, redoStack = []) {
  return { id, layers: [], undoStack, redoStack };
}

test('undo and redo share the active budget including both nearest deltas', () => {
  const source = stack('older', 47), destination = stack('newer', 44);
  const current = snapshot('current'), restored = source.at(-1);
  const { kept, opposite } = moveHistory(source, destination, current);
  assert.equal(kept.at(-1), source.at(-2));
  assert.equal(opposite.at(-1), current);
  assert.ok(opposite.length > 1 && opposite.length < destination.length);
  assert.ok(tabHistoryBytes(tab('active', [...kept, restored], [...opposite, restored])) <= HISTORY_BYTES);
  const back = moveHistory(opposite, kept, restored);
  assert.equal(back.opposite.at(-1), restored);
  assert.equal(back.kept.at(-1), destination.at(-1));
  assert.equal(source.length, 47);
  assert.equal(destination.length, 44);
});

test('small edits retain the full chain when undoing and redoing', () => {
  const stack = Array.from({length:256}, (_,i) => ({layers:[],activeLayerId:String(i)}));
  let current = {layers:[],activeLayerId:'256'}, past = stack, future = [];
  for (let i=0;i<256;i++) {
    const step = moveHistory(past, future, current);
    current = past.at(-1);
    past = step.kept;
    future = step.opposite;
  }
  assert.equal(current.activeLayerId, '0');
  assert.equal(future.length, 256);
  assert.equal(moveHistory(future,past,current).opposite.at(-1),current);
});
const inactiveBytes = (tabs, activeId) =>
  tabs.filter(t => t.id !== activeId).reduce((sum, t) => sum + tabHistoryBytes(t), 0);

test('global cap reserves one stack budget for the active scene', () => {
  assert.equal(HISTORY_GLOBAL_BYTES, 2 * HISTORY_BYTES);
});

test('two tabs keep full history: one inactive stack fits the shared budget', () => {
  let undo = [];
  for (let i = 0; i < 80; i++) undo = pushHistory(undo, snapshot('a:' + i));
  const tabs = [tab('a', undo), tab('b', [])];
  assert.ok(tabHistoryBytes(tabs[0]) > HISTORY_BYTES / 2);
  assert.equal(trimGlobalHistory(tabs, 'b'), tabs);
});

test('many parked tabs share the inactive budget and keep their newest action', () => {
  const parked = ['a', 'b', 'c', 'd'].map(id => tab(id, stack(id, 33))); // ~64 MiB each
  const active = tab('active', stack('active', 33));
  const tabs = [...parked, active];
  const newest = parked.map(t => t.undoStack.at(-1));
  const trimmed = trimGlobalHistory(tabs, 'active');
  assert.ok(inactiveBytes(trimmed, 'active') <= HISTORY_BYTES);
  assert.equal(trimmed.at(-1), active);
  trimmed.slice(0, 4).forEach((t, i) => {
    assert.equal(t.undoStack.at(-1), newest[i]);
    assert.ok(t.undoStack.length > 8, 'each tab keeps a usable undo depth');
    assert.ok(tabHistoryBytes(t) <= HISTORY_BYTES / 4 + MiB, 'shares are even');
  });
  // Inputs are not mutated.
  parked.forEach(t => assert.equal(t.undoStack.length, 33));
});

test('small histories keep everything and big tabs split the leftover', () => {
  const small = tab('small', stack('small', 5)); // ~8 MiB
  const bigA = tab('bigA', stack('bigA', 49)); // ~96 MiB
  const bigB = tab('bigB', stack('bigB', 49));
  const trimmed = trimGlobalHistory([small, bigA, bigB, tab('active', [])], 'active');
  assert.equal(trimmed[0], small);
  assert.ok(inactiveBytes(trimmed, 'active') <= HISTORY_BYTES);
  for (const t of trimmed.slice(1, 3)) {
    assert.ok(tabHistoryBytes(t) > 48 * MiB, 'leftover is shared, not winner-takes-all');
    assert.ok(tabHistoryBytes(t) <= 64 * MiB);
  }
});

test('within a tab undo spends the share before redo', () => {
  const both = tab('both', stack('undo', 33), stack('redo', 33)); // ~64 + ~64 MiB
  const other = tab('other', stack('other', 33));
  const trimmed = trimGlobalHistory([both, other, tab('active', [])], 'active');
  assert.ok(inactiveBytes(trimmed, 'active') <= HISTORY_BYTES);
  assert.ok(trimmed[0].undoStack.length > 24, 'undo depth survives');
  assert.equal(trimmed[0].redoStack.length, 1, 'redo keeps only its newest action');
  assert.equal(trimmed[0].redoStack[0], both.redoStack.at(-1));
});

test('switching tabs enforces the cap and preserves the target history', () => {
  const store = createTestStore();
  const state = store.getState;
  state().createNewScene('A', 640, 480, 24);
  const a = state().activeSceneId;
  state().createNewScene('B', 640, 480, 24);
  const b = state().activeSceneId;
  state().createNewScene('C', 640, 480, 24);
  const c = state().activeSceneId;
  // ~96 MiB of estimated history in each tab, as if all replaced images.
  // C is active, so its stack lives in the store and parks on switch.
  store.setState({
    undoStack: stack('c', 49),
    openScenes: state().openScenes.map(t =>
      t.id === c ? t : { ...t, undoStack: stack(t.id, 49) })
  });
  state().switchSceneTab(a);
  const scenes = state().openScenes;
  assert.equal(state().undoStack.length, 49, 'target tab keeps its full undo');
  const parkedBytes = scenes
    .filter(t => t.id !== a)
    .reduce((sum, t) => sum + tabHistoryBytes(t), 0);
  assert.ok(parkedBytes <= HISTORY_BYTES, `parked tabs capped, got ${parkedBytes}`);
  assert.ok(scenes.find(t => t.id === b).undoStack.length < 49, 'inactive tab was trimmed');
});

test('502 layers retain the correct artwork through repeated full undo and redo cycles', () => {
  const store = createTestStore();
  const state = store.getState;
  state().createNewScene('History',3840,2160,24);
  const base = state().layers[0];
  const layers = Array.from({length:502},(_,i)=>({...base,id:'layer-'+i,frames:{}}));
  const target = layers[250].id;
  const versions = [];
  const marks = [];
  for(let i=0;i<=256;i++){
    const next = layers.slice();
    next[250] = {...next[250],frames:{1:marks.slice()}};
    versions.push({layers:next,activeLayerId:target,selectedLayerIds:[target]});
    marks.push({id:'mark-'+i,tool:'brush',points:[{x:i,y:i}]});
  }
  const p95 = values => +values.sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1].toFixed(3);
  for(const depth of [16,128,256]){
    store.setState({...versions[depth],undoStack:versions.slice(0,depth),redoStack:[]});
    const timings = {undo:[],redo:[]};
    for(let pass=0;pass<3;pass++){
      for(const action of ['undo','redo']){
        for(let i=0;i<depth;i++){
          const start = performance.now();
          state()[action]();
          timings[action].push(performance.now()-start);
          const expected = versions[action==='undo'?depth-i-1:i+1];
          assert.ok(state().layers===expected.layers,'unexpected layer snapshot');
          assert.equal(state().activeLayerId,target);
          assert.equal(state().undoStack.length+state().redoStack.length,depth);
        }
      }
    }
    console.log('HistoryStoreP95ms',depth,p95(timings.undo),p95(timings.redo));
  }
});

function createTestStore() {
  const code = require('esbuild').buildSync({
    entryPoints: [path.resolve(__dirname, '../src/store/useHarmonyStore.ts')],
    bundle: true, write: false, format: 'iife', globalName: 'editor',
    define: { 'process.env.NODE_ENV': '"production"' }
  }).outputFiles[0].text;
  const sandbox = { Image: class {}, crypto: require('node:crypto'), console,
    localStorage: { getItem: () => null, setItem() {} },
    window: { addEventListener() {}, setTimeout() {}, clearTimeout() {} } };
  vm.runInNewContext(code, sandbox);
  return sandbox.editor.useHarmonyStore;
}
