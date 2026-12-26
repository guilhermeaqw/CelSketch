const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./deferredHarness.cjs');

function fixture() {
  const h = harness();
  const listeners = new Set();
  const frameIndex = require('../src/utils/frameIndex.ts');
  const reads = [], resolutions = [], sources = [];
  const stroke = id => ({ id, points: [] });
  const layers = Array.from({ length: 500 }, (_, i) => ({
    id: String(i), frames: { 1: [stroke(i)] }, holdFrames: true
  }));
  function track(stack) {
    return new Proxy(stack, {
      get(target, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads.push(Number(key));
        return target[key];
      }
    });
  }
  let state = {
    layers: track(layers), currentFrame: 1, canvasWidth: 120, canvasHeight: 72, infiniteCanvas: false
  };
  let canvas, cleanup;
  h.sandbox.IntersectionObserver = class {
    constructor(notify) { this.notify = notify; }
    observe(target) { this.notify([{ target, isIntersecting: true }]); }
    unobserve() {}
  };
  const { LayerThumbnail } = h.load('../src/components/LayerThumbnail.tsx', {
    './setIntersecting': h.load('../src/components/setIntersecting.ts'),
    react: {
      memo: fn => fn, useRef: () => ({ current: canvas }), useEffect: fn => { cleanup = fn(); }
    },
    'react/jsx-runtime': { jsx: (type, props) => typeof type === 'function' && type(props) },
    '../store/useHarmonyStore': { useHarmonyStore: {
      getState: () => state,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
    } },
    '../utils/frameIndex': {
      getEffectiveCelSourceFrame(layer, frame) {
        resolutions.push(layer.id);
        return frameIndex.getEffectiveCelSourceFrame(layer, frame);
      }
    },
    '../store/historyBudget': { isDirectStrokeAppend: () => false },
    '../utils/layerHistoryCache': { thumbnailSource(...args) { sources.push(args); } },
    '../utils/canvasRenderer': { renderStroke: (ctx, mark) => ctx.pixels.push(mark.id) }
  });
  function mount(layer) {
    const ctx = {
      pixels: [], clearRect() { this.pixels.length = 0; },
      save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, rect() {}, clip() {}
    };
    canvas = { width: 120, height: 72, getContext: () => ctx };
    LayerThumbnail({ layer });
    return { pixels: ctx.pixels, unmount: cleanup };
  }
  function update(patch) {
    reads.length = resolutions.length = sources.length = 0;
    const prev = state;
    state = { ...prev, ...patch };
    if (patch.layers) state.layers = track(patch.layers);
    listeners.forEach(fn => fn(state, prev));
    h.advance(90);
    h.idle();
  }
  return { layers, mount, update, reads, resolutions, sources, stroke, h };
}

test('pen-up only looks up visible slots and resolves the edited layer', () => {
  const { layers, mount, update, reads, resolutions, stroke, h } = fixture();
  const slots = [0, 37, 499];
  const rows = slots.map(i => mount(layers[i]));
  h.idle();
  const edited = layers.slice();
  edited[37] = { ...layers[37], frames: { 1: [...layers[37].frames[1], stroke('new')] } };
  update({ layers: edited });
  assert.deepEqual(rows.map(row => row.pixels), [[0], [37, 'new'], [499]]);
  assert.deepEqual([...new Set(reads)].sort((a, b) => a - b), slots);
  assert.deepEqual(new Set(resolutions), new Set(['37']));
  update({ activeLayerId: '499' });
  assert.deepEqual(reads, []);
  assert.deepEqual(resolutions, []);
  rows.forEach(row => row.unmount());
});

test('resizing a held cel requests its original bitmap at the new document size', () => {
  const { layers, mount, update, sources, h } = fixture();
  const row = mount(layers[0]);
  h.idle();
  update({ currentFrame: 3 });
  assert.deepEqual(sources, []);
  update({ canvasWidth: 180, canvasHeight: 108 });
  assert.deepEqual(sources, [['0', 1, layers[0].frames[1], 180, 108]]);
  assert.deepEqual(row.pixels, [0]);
  row.unmount();
});

test('thumbnails follow the ID across reordering, exposure changes, removal and undo', () => {
  const { layers, mount, update, stroke, h } = fixture();
  const row = mount(layers[0]);
  h.idle();
  assert.deepEqual(row.pixels, [0]);
  const moved = { ...layers[0], frames: { 1: [stroke('a')], 4: [stroke('b')] } };
  const stack = [layers[1], moved];
  update({ layers: stack });
  assert.deepEqual(row.pixels, ['a']);
  update({ currentFrame: 3 });
  assert.deepEqual(row.pixels, ['a']);
  update({ layers: [layers[1], { ...moved, holdFrames: false }] });
  assert.deepEqual(row.pixels, []);
  update({ currentFrame: 4 });
  assert.deepEqual(row.pixels, ['b']);
  update({ layers: [layers[1]] });
  assert.deepEqual(row.pixels, []);
  update({ layers: stack });
  assert.deepEqual(row.pixels, ['b']);
  row.unmount();
});
