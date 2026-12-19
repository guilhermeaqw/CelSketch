const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { HISTORY_LIMIT, HISTORY_BYTES, pushHistory } = require('../src/store/historyBudget.ts');

function frame(strokes) {
  return { layers: [{ id: 'ink', frames: { 1: strokes } }] };
}

test('lightweight history evicts oldest first without mutating prior stacks', () => {
  assert.ok(HISTORY_LIMIT > 40);
  let stack = [];
  for (let i = 0; i < HISTORY_LIMIT + 9; i++) {
    const prev = Object.freeze(stack);
    stack = pushHistory(prev, { layers: [], totalFrames: i });
  }
  assert.equal(stack.length, HISTORY_LIMIT);
  assert.equal(stack[0].totalFrames, 9);
  assert.equal(stack.at(-1).totalFrames, HISTORY_LIMIT + 8);
});

test('shared JPEG survives edits without being charged for every snapshot', () => {
  const image = { tool: 'image', imageDataUrl: 'x'.repeat(1024 * 1024), points: [] };
  let stack = [];
  for (let i = 0; i < HISTORY_LIMIT; i++) {
    stack = pushHistory(stack, frame([image, { id: String(i), points: [{ x:i, y:1 }] }]));
  }
  assert.equal(stack.length, HISTORY_LIMIT);
  assert.equal(stack[0].layers[0].frames[1][0], image);
});

test('large shared document keeps small edits through undo and redo', () => {
  const store = createTestStore();
  const state = store.getState;
  state().createNewScene('Large', 640, 480, 24);
  // Sparse samples exceed the estimate without allocating millions of objects.
  const points = [{ x: 0, y: 0 }];
  points[1500000] = { x: 1, y: 1 };
  state().addStroke({ id: 'base', tool: 'brush', size: 3, points });
  store.setState({ undoStack: [] });
  const strokes = () => state().layers.find(l => l.id === state().activeLayerId).frames[1];
  for (let i = 1; i <= 8; i++) {
    state().addStroke({ id: String(i), tool: 'brush', size: 3, points: [{ x: i, y: 1 }] });
  }
  assert.equal(state().undoStack.length, 8);
  for (let i = 8; i > 0; i--) {
    state().undo();
    assert.equal(strokes().length, i);
  }
  assert.ok(strokes()[0].points === points);
  assert.equal(state().redoStack.length, 8);
  for (let i = 1; i <= 8; i++) {
    state().redo();
    assert.equal(strokes().at(-1).id, String(i));
  }
});

test('independent image data trims history, newest action always survives', () => {
  const payload = 'x'.repeat(HISTORY_BYTES / 8);
  let stack = [];
  for (let i = 0; i < 8; i++) {
    stack = pushHistory(stack, frame([{ imageDataUrl: payload + i }]));
  }
  // Newest plus three independent images. A fourth exceeds the cap with overhead.
  assert.equal(stack.length, 4);
  assert.ok(stack[0].layers[0].frames[1][0].imageDataUrl.endsWith('4'));
  const huge = frame([{imageDataUrl:payload.repeat(5)}]);
  const next = pushHistory(stack, huge);
  assert.equal(next.length, 4);
  assert.ok(next.at(-1) === huge);
  const trimmed = pushHistory(next, frame([]));
  assert.equal(trimmed.length, 1);
  assert.equal(trimmed[0].layers[0].frames[1].length, 0);
});

test('additional history accepts exactly the budget and rejects any excess', () => {
  // Two containers, two properties, one string header and 104 bytes per sample.
  const available = HISTORY_BYTES - (2 * 64 + 2 * 32 + 24);
  const points = [{ x: 1, y: 2 }];
  points[Math.floor(available / 104) - 1] = points[0];
  const padding = 'x'.repeat((available % 104) / 2);
  const newest = frame([]);
  assert.equal(pushHistory([{ points, padding }], newest).length, 2);
  assert.equal(pushHistory([{ points, padding: padding + 'x' }], newest).length, 1);
});

test('invalid estimates stop retention before any older entries are admitted', () => {
  const newest = frame([]);
  for (const length of [NaN, Infinity, -100, 1.25 / 104]) {
    const points = new Proxy([{ x: 1, y: 2 }], {
      get: (target, key) => key === 'length' ? length : target[key]
    });
    assert.deepEqual(pushHistory([frame([]), { points }], newest), [newest]);
  }
});

test('point-heavy strokes consume budget without enumerating every sample', () => {
  const points = new Array(500000);
  points[0] = { x:1, y:2, pressure:0.5 };
  let stack = [];
  for (let i=0; i<6; i++) stack = pushHistory(stack, frame([{ points:points.slice() }]));
  assert.equal(stack.length, 3);
});

function createTestStore() {
  const code = require('esbuild').buildSync({
    entryPoints: [path.resolve(__dirname, '../src/store/useHarmonyStore.ts')],
    bundle:true, write:false, format:'iife', globalName:'editor',
    define:{'process.env.NODE_ENV':'"production"'}
  }).outputFiles[0].text;
  const sandbox = { Image:class {}, crypto:require('node:crypto'), console,
    localStorage:{getItem:()=>null,setItem(){}}, window:{addEventListener(){},setTimeout(){},clearTimeout(){}} };
  vm.runInNewContext(code, sandbox);
  return sandbox.editor.useHarmonyStore;
}

test('undo restores multi-selection and redo targets only the pasted layer for deletion', () => {
  const state = createTestStore().getState;
  state().createNewScene('Paste',640,480,24);
  const original = state().activeLayerId;
  state().addLayer('Ink');
  const ink = state().activeLayerId;
  state().toggleSelectLayer(original,true);
  const before = [...state().selectedLayerIds];
  assert.deepEqual(before,[ink,original]);
  state().pasteLayer([{id:'copy',tool:'brush',size:3,points:[{x:10,y:10}]}]);
  const pasted = state().activeLayerId;
  state().undo();
  assert.equal(state().activeLayerId,original);
  assert.deepEqual([...state().selectedLayerIds],before);
  state().redo();
  assert.equal(state().activeLayerId,pasted);
  assert.deepEqual([...state().selectedLayerIds],[pasted]);
  state().deleteSelectedLayers();
  const remaining = state().layers.map(layer => layer.id);
  assert.ok(remaining.includes(original) && remaining.includes(ink));
  assert.ok(!remaining.includes(pasted));
});

test('legacy history falls back to the restored active layer', () => {
  const store = createTestStore();
  const state = store.getState;
  state().createNewScene('Legacy',640,480,24);
  const original = state().activeLayerId;
  state().addLayer('Ink');
  const ink = state().activeLayerId;
  store.setState({undoStack:[{layers:state().layers,activeLayerId:original}]});
  state().undo();
  assert.equal(state().activeLayerId,original);
  assert.deepEqual([...state().selectedLayerIds],[original]);
  state().redo();
  assert.deepEqual([...state().selectedLayerIds],[ink]);
});

test('real store preserves long undo/redo, scene isolation and branching', () => {
  const state = createTestStore().getState;
  state().createNewScene('A',640,480,24);
  const id=state().activeSceneId;
  const draw=i=>state().addStroke({id:'stroke-'+i,tool:'brush',size:3,points:[{x:i,y:10}]});
  const strokes=()=>state().layers.find(l=>l.id===state().activeLayerId).frames[1];
  for(let i=0;i<HISTORY_LIMIT+4;i++) draw(i);
  assert.equal(state().undoStack.length,HISTORY_LIMIT);
  state().createNewScene('B',640,480,24);
  assert.equal(state().undoStack.length,0);
  state().switchSceneTab(id);
  assert.equal(state().openScenes.find(tab=>tab.id===id).undoStack.length,0);
  assert.equal(state().undoStack.length,HISTORY_LIMIT);
  for(let i=0;i<HISTORY_LIMIT+1;i++) state().undo();
  assert.equal(strokes().length,4);
  assert.equal(state().redoStack.length,HISTORY_LIMIT);
  state().createNewScene('C',640,480,24);
  state().closeSceneTab(state().activeSceneId);
  state().switchSceneTab(id);
  assert.equal(state().openScenes.find(tab=>tab.id===id).redoStack.length,0);
  assert.equal(state().redoStack.length,HISTORY_LIMIT);
  for(let i=0;i<HISTORY_LIMIT;i++) state().redo();
  assert.equal(strokes().length,HISTORY_LIMIT+4);
  state().undo();
  draw(999);
  assert.equal(state().redoStack.length,0);
  assert.equal(strokes().at(-1).id,'stroke-999');
});

test('stroke batches preserve earlier frames and duration metadata across edits', () => {
  const state = createTestStore().getState;
  state().createNewScene('Shared', 640, 480, 24);
  const id = state().activeLayerId;
  const layer = () => state().layers.find(l => l.id === id);
  const ink = i => ({id:'ink-'+i,tool:'brush',size:3,points:[{x:i,y:5}]});
  state().addStroke(ink(1));
  state().setCelDuration(id, 1, 3);
  const original = layer();
  state().addStrokesBatch([ink(2),ink(3)]);
  assert.equal(original.frames[1].length,1);
  assert.equal(layer().frames[1][0],original.frames[1][0]);
  assert.equal(layer().frames[1].length,3);
  state().setCelDuration(id, 1, 5);
  state().undo();
  assert.equal(layer().celDurations[1],3);
  assert.equal(layer().frames[1].length,1);
  state().redo();
  assert.equal(layer().celDurations[1],5);
  assert.equal(layer().frames[1].length,3);
});

test('direct appends defer reading old strokes until full accounting is needed', () => {
  const { appendHistoryStrokes } = require('../src/store/historyBudget.ts');
  const points = [{ x: 0, y: 0 }];
  points.length = 1500000;
  let reads = 0;
  const base = [{ get points() { reads++; return points; } }];
  const before = frame(base);
  const after = frame(appendHistoryStrokes(base, [{ id: 'new' }]));

  assert.equal(pushHistory([before], after).length, 2);
  assert.equal(pushHistory([after], before).length, 2);
  assert.equal(reads, 0);

  const empty = { layers: [] };
  assert.deepEqual(pushHistory([after], empty), [empty]);
  assert.equal(reads, 1);
});

test('incremental accounting matches ordinary arrays for appended images and branches', () => {
  const { appendHistoryStrokes } = require('../src/store/historyBudget.ts');
  let fast=[], plain=[], strokes=[];
  const image='x'.repeat(HISTORY_BYTES/12);
  for(let i=0;i<12;i++){
    if(i===7) strokes=strokes.slice(0,1);
    const added=[{id:String(i),tool:'image',points:[],imageDataUrl:image+i}];
    strokes=appendHistoryStrokes(strokes,added);
    fast=pushHistory(fast,frame(strokes));
    plain=pushHistory(plain,frame(strokes.slice()));
    assert.equal(fast.length,plain.length);
  }
  assert.equal(fast.length,5);
});
