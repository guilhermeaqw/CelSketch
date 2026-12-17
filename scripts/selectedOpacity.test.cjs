const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');

const source = buildSync({
  stdin: { resolveDir: __dirname, contents: `
    export { createCelAndStrokeSlice } from '../src/store/slices/celAndStrokeSlice';
    export { createProjectSlice } from '../src/store/slices/projectSlice';
    export { getLayerEffectiveOpacity } from '../src/utils/layerResolver';
  ` },
  platform: 'node', bundle: true, write: false
}).outputFiles[0].text;
const api = {};
new Function('module', 'require', 'Image', source)(api, require, class {});
const { createCelAndStrokeSlice, createProjectSlice, getLayerEffectiveOpacity } = api.exports;

function editor(frame) {
  const key = (x, opacity) => ({ x, y: 0, rotation: 0, scale: 1, opacity });
  const ink = { id: 'ink', type: 'drawing', frames: {}, opacity: 1 };
  const post = { ...ink, id: 'post', adjustment: true, postProcess: { enabled: true },
    keyframes: { 1: key(0, .8), 3: key(10, .4) } };
  const layers = [ink, post, { ...post, id: 'locked', locked: true }];
  let state = { layers, currentFrame: frame, totalFrames: 3, activeLayerId: 'ink',
    selectedLayerIds: layers.map(l => l.id), undoStack: [], redoStack: [{}] };
  const get = () => state;
  const set = update => { state = { ...state, ...update(state) }; };
  return { get, ...createCelAndStrokeSlice(set, get), ...createProjectSlice(set, get) };
}

test('a new opacity edit after undo invalidates the previous redo', () => {
  const e = editor(2);
  e.setSelectedLayersOpacity(.2);
  e.undo();
  assert.equal(e.get().redoStack.length, 1);
  e.setSelectedLayersOpacity(.4);
  assert.equal(e.get().redoStack.length, 0);
  e.redo();
  assert.equal(e.get().layers[1].keyframes[2].opacity, .4);
  assert.equal(e.get().layers[0].opacity, .4);
});

for (const frame of [1, 2]) {
  test('mixed selection edits keyed opacity atomically at frame ' + frame, () => {
    const e = editor(frame);
    const before = structuredClone(e.get().layers);
    e.setSelectedLayersOpacity(.2);
    const { layers, undoStack, redoStack } = e.get();
    assert.equal(layers[0].opacity, .2);
    assert.equal(getLayerEffectiveOpacity(layers[1], layers, frame), .2);
    assert.equal(layers[1].keyframes[frame].x, frame === 1 ? 0 : 5);
    assert.deepEqual(layers[1].keyframes[3], before[1].keyframes[3]);
    assert.deepEqual(layers[2], before[2]);
    assert.equal(undoStack.length, 1);
    assert.equal(redoStack.length, 0);
    e.setSelectedLayersOpacity(.2);
    assert.equal(e.get().undoStack.length, 1);
    e.undo();
    assert.deepEqual(e.get().layers, before);
    e.redo();
    assert.deepEqual(e.get().layers, layers);
  });
}

test('dragging opacity creates a single undo step for all selected layers', () => {
  const e = editor(2);
  const gesture = {};
  for (const value of [.25,.15,.4]) e.setSelectedLayersOpacity(value, gesture);
  assert.equal(e.get().undoStack.length, 1);
  e.undo();
  assert.equal(e.get().layers[0].opacity, 1);
  assert.equal(e.get().layers[1].keyframes[2], undefined);
});
