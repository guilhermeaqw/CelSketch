const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { HISTORY_LIMIT } = require('../src/store/historyBudget.ts');

// Same in-memory store fixture as history-budget.test.cjs, no Electron or disk project.
const source = require('esbuild').buildSync({
  entryPoints: [path.resolve(__dirname, '../src/store/useHarmonyStore.ts')],
  bundle: true, write: false, format: 'iife', globalName: 'editor',
  define: {'process.env.NODE_ENV': '"production"'}
}).outputFiles[0].text;

function editor() {
  const sandbox = { Image: class {}, crypto: require('node:crypto'), console,
    localStorage: { getItem: () => null, setItem() {} },
    window: { addEventListener() {}, setTimeout() {}, clearTimeout() {} } };
  vm.runInNewContext(source, sandbox);
  const state = sandbox.editor.useHarmonyStore.getState;
  const draw = id => state().addStroke({id, tool:'brush', size:3, points:[{x:2,y:4}]});
  const ids = () => Array.from(state().layers.find(l => l.id === state().activeLayerId).frames[1] ?? [], st => st.id);
  const tab = id => state().openScenes.find(t => t.id === id);
  const save = () => JSON.parse(JSON.stringify(state().exportProjectData()));
  return {state, draw, ids, tab, save};
}

// Check reachability directly, independent of timing and garbage collection.
function reaches(root, needle, seen = new Set()) {
  if (root === needle) return true;
  if (!root || typeof root !== 'object' || seen.has(root)) return false;
  seen.add(root);
  return Object.values(root).some(value => reaches(value, needle, seen));
}

test('cleared strokes leave the store after undo eviction, including a freshly loaded tab', () => {
  const {state, draw, ids, save} = editor();
  state().createNewScene('A',640,480,24);
  draw('discard');
  const data = save();
  state().closeSceneTab(state().activeSceneId);
  state().loadProjectData(data,'A.celsketch');
  const old = state().layers.find(l => l.id === state().activeLayerId).frames[1][0];
  assert.equal(old.id, 'discard');
  state().clearCurrentFrame();
  state().undo();
  assert.deepEqual(ids(), ['discard']);
  state().redo();
  for (let i=0; i<HISTORY_LIMIT; i++) draw('new-'+i);
  assert.equal(state().undoStack.length, HISTORY_LIMIT);
  assert.equal(reaches(state().undoStack, old), false);
  assert.equal(reaches(state(), old.points), false);
  for (let i=0; i<HISTORY_LIMIT; i++) state().undo();
  assert.deepEqual(ids(), []);
});

test('branch drops abandoned redo after switching tabs and preserves other tab history', () => {
  const {state, draw, ids, tab} = editor();
  state().createNewScene('A',640,480,24);
  const a = state().activeSceneId;
  draw('base'); draw('abandoned');
  const old = state().layers.find(l => l.id === state().activeLayerId).frames[1][1];
  state().createNewScene('B',640,480,24);
  const b = state().activeSceneId;
  draw('b1'); draw('b2'); state().undo();
  state().switchSceneTab(a);
  const parked = tab(b);
  state().undo(); draw('branch');
  assert.deepEqual(ids(), ['base','branch']);
  assert.equal(reaches(state(), old), false);
  assert.equal(tab(b), parked);
  state().switchSceneTab(b);
  assert.deepEqual(ids(), ['b1']);
  state().redo();
  assert.deepEqual(ids(), ['b1','b2']);
  state().closeSceneTab(b);
  assert.deepEqual(ids(), ['base','branch']);
  state().undo();
  assert.deepEqual(ids(), ['base']);
});

test('reopen by path keeps edits, closing inactive tab and reloading serialized data preserve layers', () => {
  const {state, draw, ids, save, tab} = editor();
  state().createNewScene('Original',640,480,24);
  const b = state().activeSceneId;
  const disk = save();
  const file = 'loaded.celsketch';
  const a = state().loadProjectData(disk,file).sceneId;
  draw('one'); draw('two'); state().undo();
  state().switchSceneTab(b);
  assert.equal(state().loadProjectData(disk,file).wasAlreadyOpen,true);
  assert.equal(state().activeSceneId,a);
  assert.deepEqual(ids(), ['one']);
  state().redo();
  state().closeSceneTab(b);
  assert.equal(state().loadProjectData(disk,file).wasAlreadyOpen,true);
  assert.deepEqual(ids(), ['one','two']);
  assert.equal(tab(a).layers.length,0);
  const saved = save();
  state().closeSceneTab(a);
  assert.equal(state().loadProjectData(saved,file).wasAlreadyOpen,false);
  assert.deepEqual(ids(), ['one','two']);
  assert.deepEqual(save().layers,saved.layers);
});

test('switching a loaded scene without history preserves the exact layers on every return', () => {
  const {state, draw, ids, save, tab} = editor();
  state().createNewScene('A',640,480,24);
  const a = state().activeSceneId;
  assert.equal(tab(a).layers.length,0);
  draw('shared');
  const aLayers = state().layers;
  const b = state().loadProjectData(save(),'copy.celsketch').sceneId;
  const bLayers = state().layers;
  assert.notEqual(aLayers,bLayers);
  for (let i=0; i<3; i++) {
    state().switchSceneTab(a);
    assert.equal(tab(b).layers,bLayers);
    assert.equal(state().layers,aLayers);
    state().switchSceneTab(b);
    assert.equal(tab(a).layers,aLayers);
    assert.equal(tab(b).layers.length,0);
    assert.equal(state().layers,bLayers);
    assert.deepEqual(ids(), ['shared']);
  }
  state().clearCurrentFrame();
  state().closeSceneTab(b);
  assert.equal(state().layers,aLayers);
  assert.deepEqual(ids(), ['shared']);
  assert.equal(reaches(state(),bLayers),false);
});
