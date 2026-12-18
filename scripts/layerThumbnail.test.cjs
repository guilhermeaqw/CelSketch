const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function fixture() {
  const observers = [], listeners = new Set(), frames = new Map();
  let seq = 0, effect, canvas;
  const state = {
    currentFrame: 1, canvasWidth: 120, canvasHeight: 72, infiniteCanvas: false,
    layers: Array.from({length: 100}, (_, id) => ({id: String(id), frames: {1: [{id}]}}))
  };
  class Observer {
    targets = new Set();
    constructor(callback) { this.notify = callback; observers.push(this); }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.targets.clear(); }
    takeRecords() { return []; }
  }
  const mocks = {
    react: {memo: fn => fn, useRef: () => ({current: canvas}), useEffect: fn => { effect = fn; }},
    'react/jsx-runtime': {jsx: (type, props) => typeof type === 'function' && type(props)},
    '../store/useHarmonyStore': {useHarmonyStore: {
      getState: () => state,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
    }},
    '../utils/frameIndex': {getEffectiveCelSourceFrame: () => 1},
    '../utils/layerHistoryCache': {thumbnailSource: () => undefined},
    '../utils/canvasRenderer': {renderStroke: (ctx, stroke) => ctx.drawn.push(stroke.id)}
  };
  const source = readFileSync(require.resolve('../src/components/LayerThumbnail.tsx'), 'utf8');
  const {outputText} = ts.transpileModule(source, {fileName:'LayerThumbnail.tsx', compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX
  }});
  const exports = {};
  runInNewContext(outputText, {
    exports, require: name => mocks[name] || {}, IntersectionObserver: Observer, performance,
    requestAnimationFrame(fn) { frames.set(++seq,fn); return seq; },
    cancelAnimationFrame(id) { frames.delete(id); }
  });
  function mount(layer) {
    const ctx = {drawn: [], clearRect(){}, save(){}, restore(){}, translate(){}, scale(){},
      beginPath(){}, rect(){}, clip(){}};
    canvas = {width:120, height:72, getContext:()=>ctx};
    exports.LayerThumbnail({layer});
    return {target:canvas, drawn:ctx.drawn, unmount:effect()};
  }
  function flush() {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(fn => fn());
  }
  return {observers, listeners, frames, state, mount, flush};
}

test('10K panels share one paint per frame, skip hidden rows and read latest edits', () => {
  const { observers, frames, state, mount, flush } = fixture();
  state.canvasHeight = 10240;
  const rows = state.layers.slice(0, 4).map(mount);
  observers[0].notify(rows.map(row => ({target: row.target, isIntersecting: true})));
  assert.equal(frames.size, 1);
  flush();
  assert.deepEqual(rows.map(row => row.drawn), [[0], [], [], []]);
  observers[0].notify([{target: rows[1].target, isIntersecting: false}]);
  state.layers = state.layers.map(l => l.id === '2' ? {...l, frames:{1:[{id:'new'}]}} : l);
  flush();
  assert.deepEqual(rows.map(row => row.drawn), [[0], [], ['new'], []]);
  assert.equal(frames.size, 1);
  rows.forEach(row => row.unmount());
  assert.equal(frames.size, 0);
});

test('folder expansion shares one observer and remounts only paint current visible cels', () => {
  const {observers, listeners, frames, state, mount, flush} = fixture();
  const rows = state.layers.map(mount);
  assert.equal(observers.length, 1);
  const [observer] = observers;
  const entry = (row, isIntersecting=true) => ({target:row.target, isIntersecting});
  assert.equal(observer.targets.size, 100);
  observer.notify([entry(rows[0]), entry(rows[1]), entry(rows[2]), entry(rows[1],false)]);
  assert.equal(listeners.size, 2);
  assert.equal(frames.size, 2);
  rows.slice(1).forEach(row => row.unmount());
  assert.equal(observer.targets.size, 1);
  assert.equal(frames.size, 1);
  state.layers = state.layers.map((l,i) => i===2 ? {...l,frames:{1:[{id:'edited'}]}} : l);
  const reopened = state.layers.slice(1).map(mount);
  assert.equal(observers.length, 1);
  observer.notify([entry(rows[2]), entry(reopened[1]), entry(rows[0])]);
  assert.equal(listeners.size, 2);
  assert.equal(frames.size, 2);
  flush();
  assert.deepEqual(rows[0].drawn, [0]);
  assert.deepEqual(rows[2].drawn, []);
  assert.deepEqual(reopened[0].drawn, []);
  assert.deepEqual(reopened[1].drawn, ['edited']);
  rows[0].unmount();
  reopened.forEach(row => row.unmount());
  assert.equal(observer.targets.size, 0);
  assert.equal(listeners.size, 0);
  assert.equal(frames.size, 0);
});
