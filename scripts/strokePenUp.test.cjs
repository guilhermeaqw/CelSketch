const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');

// Resolve the store's extensionless TypeScript imports directly in Node.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === '../../utils/canvasRenderer') {
      const source = 'export function renderStroke() { throw Error("Unexpected canvas rendering"); }';
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
    }
    if (name.startsWith('.') && !name.endsWith('.ts')) return next(name + '.ts', context);
    return next(name, context);
  }
});
const { createStrokeSlice } = require('../src/store/slices/strokeSlice.ts');
hooks.deregister();

function layer(id, extra = {}) {
  return { id, type: 'drawing', frames: { 1: [] }, ...extra };
}

function editor(layers, activeLayerId) {
  let state = { layers, activeLayerId, currentFrame: 1, selectedLayerIds: [activeLayerId],
    undoStack: [], redoStack: [{}] };
  const actions = createStrokeSlice(update => {
    state = { ...state, ...update(state) };
  });
  return {
    ...actions,
    state: () => state,
    change: patch => { state = { ...state, ...patch }; }
  };
}

const pen = { id: 'pen', tool: 'brush', points: [{ x: 1, y: 2 }] };

test('repeated pen-up skips inactive ID lookups and preserves snapshot identity', () => {
  let reads = 0;
  const layers = Array.from({ length: 1002 }, (_, i) => layer(String(i)));
  Object.defineProperty(layers[0], 'id', {
    enumerable: true,
    get() { reads++; return '0'; }
  });
  const e = editor(layers, '1001');
  e.addStroke(pen);
  const previous = e.state().layers;
  reads = 0;
  e.addStrokesBatch([pen, pen]);
  assert.equal(reads, 0);
  const state = e.state();
  assert.equal(state.undoStack.length, 2);
  assert.equal(state.undoStack[1].layers, previous);
  assert.equal(state.layers[0], layers[0]);
  assert.equal(previous[1001].frames[1].length, 1);
  assert.equal(state.layers[1001].frames[1].length, 3);
  assert.deepEqual(state.redoStack, []);
});

test('duplicates keep first-layer eligibility and distinct single/batch alpha rules', () => {
  const e = editor([layer('a', { alphaLock: true }), layer('b'), layer('a', { locked: true })], 'a');
  e.addStroke(pen);
  e.addStrokesBatch([pen]);
  const [first, other, last] = e.state().layers;
  assert.deepEqual(first.frames[1].map(st => st.alphaLock), [true, true]);
  assert.deepEqual(last.frames[1].map(st => st.alphaLock), [true, undefined]);
  assert.deepEqual(other.frames[1], []);
  e.change({ layers: [last, other, first] });
  e.addStroke(pen);
  e.addStrokesBatch([pen]);
  assert.equal(e.state().undoStack.length, 2);
});

test('changing the active ID or the layer order invalidates previous positions', () => {
  const e = editor([layer('a'), layer('b')], 'a');
  e.addStroke(pen);
  e.change({ activeLayerId: 'b' });
  e.addStroke(pen);
  e.change({ layers: e.state().layers.slice().reverse() });
  e.addStrokesBatch([pen]);
  assert.deepEqual(e.state().layers.map(l => l.frames[1].length), [2, 1]);
  e.change({ activeLayerId: 'missing' });
  e.addStroke(pen);
  assert.equal(e.state().undoStack.length, 3);
});

test('first erase on a held exposure keeps its source and undo snapshot intact',()=>{
  const marks=Array.from({length:2000},(_,i)=>({...pen,id:'p'+i,
    points:Array.from({length:100},(_,j)=>({x:i,y:j,pressure:.75}))}));
  const old=layer('a',{holdFrames:true,frames:{1:marks}});
  const e=editor([old],'a');
  e.change({currentFrame:2});
  e.addStroke({...pen,tool:'eraser'});
  const {layers,undoStack}=e.state();
  assert.equal(layers[0].frames[2].length,marks.length+1);
  assert.equal(layers[0].frames[1],marks);
  assert.equal(layers[0].frames[2][1000].points,marks[1000].points);
  assert.notEqual(layers[0].frames[2][1000].id,marks[1000].id);
  assert.equal(undoStack[0].layers[0].frames[2],undefined);
});
