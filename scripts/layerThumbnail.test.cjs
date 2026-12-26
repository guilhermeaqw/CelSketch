const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./deferredHarness.cjs');

function fixture(getCachedImage) {
  const h = harness();
  const observers = [], listeners = new Set();
  let effect, canvas;
  const state = {
    currentFrame: 1, canvasWidth: 120, canvasHeight: 72, infiniteCanvas: false,
    layers: Array.from({length: 100}, (_, id) => ({id: String(id), frames: {1: [{id, points: []}]}}))
  };
  class Observer {
    targets = new Set();
    constructor(callback) { this.notify = callback; observers.push(this); }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.targets.clear(); }
    takeRecords() { return []; }
  }
  h.sandbox.IntersectionObserver = Observer;
  const win = new EventTarget();
  h.sandbox.addEventListener = win.addEventListener.bind(win);
  h.sandbox.removeEventListener = win.removeEventListener.bind(win);
  h.sandbox.dispatchEvent = win.dispatchEvent.bind(win);
  h.sandbox.document = Object.assign(new EventTarget(), {hidden:false, hasFocus:()=>true, createElement: () => ({
    width: 0, height: 0, getContext: () => ({drawImage() {}})
  })});
  const mocks = {
    './setIntersecting': h.load('../src/components/setIntersecting.ts'),
    '../utils/layerResolver': {getCachedImage},
    '../utils/celIdentity': require('../src/utils/celIdentity.ts'),
    './canvas/infiniteView': {viewportLayer: () => ({paint: (ctx, stroke) => ctx.drawn.push(stroke.id)})},
    react: {memo: fn => fn, useRef: () => ({current: canvas}), useEffect: fn => { effect = fn; }},
    'react/jsx-runtime': {jsx: (type, props) => typeof type === 'function' && type(props)},
    '../store/useHarmonyStore': {useHarmonyStore: {
      getState: () => state,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
    }},
    '../store/historyBudget': {isDirectStrokeAppend: () => false},
    '../utils/frameIndex': {getEffectiveCelSourceFrame: () => 1},
    '../utils/layerHistoryCache': {thumbnailSource: () => undefined},
    '../utils/canvasRenderer': {renderStroke: (ctx, stroke) => ctx.drawn.push(stroke.id)}
  };
  const exports = h.load('../src/components/LayerThumbnail.tsx', mocks);
  function mount(layer) {
    const ctx = {drawn: [], copies: 0, clearRect(){}, save(){}, restore(){}, translate(){}, scale(){}, getTransform(){return {}},
      beginPath(){}, rect(){}, clip(){}, drawImage(){ ctx.copies++; }};
    canvas = {width:120, height:72, getContext:()=>ctx};
    exports.LayerThumbnail({layer});
    return {target:canvas, drawn:ctx.drawn, copies:()=>ctx.copies, unmount:effect()};
  }
  function edit(id, strokeId) {
    const prev = {...state};
    state.layers = state.layers.map(l => l.id === id ? {...l, frames:{1:[{id:strokeId, points:[]}]}} : l);
    listeners.forEach(fn => fn(state, prev));
  }
  // Quiet (90ms) + idle; a primeira pintura pula o quiet mas não o idle.
  function settle() {
    h.advance(90);
    h.idle();
  }
  return {h, observers, listeners, state, mount, edit, settle};
}

test('unfocused opening skips thumbnails and resumes only visible rows with current pixels', () => {
  const {h, observers, listeners, state, mount, edit, settle} = fixture();
  const win = h.sandbox, doc = win.document;
  doc.hasFocus = () => false;
  const rows = state.layers.slice(0, 22).map(mount);
  const entry = (row, isIntersecting=true) => ({target:row.target, isIntersecting});
  observers[0].notify(rows.map(row => entry(row)));
  settle();
  assert.equal(rows.flatMap(row => row.drawn).length, 0);
  assert.equal(listeners.size, 0);
  edit('0', 'latest');
  observers[0].notify(rows.slice(1).map(row => entry(row, false)));
  doc.hidden = true;
  doc.hasFocus = () => true;
  win.dispatchEvent(new Event('focus'));
  assert.equal(listeners.size, 0);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  settle();
  assert.equal(listeners.size, 1);
  assert.deepEqual(rows[0].drawn, ['latest']);
  rows.forEach(row => row.unmount());
});

test('blur cancels queued 10K work and unmounted rows stay stopped', () => {
  const {h, observers, listeners, state, mount, edit, settle} = fixture();
  state.canvasHeight = 10240;
  const rows = state.layers.slice(0, 2).map(mount);
  observers[0].notify(rows.map(row => ({target:row.target, isIntersecting:true})));
  settle();
  assert.equal(h.frames.size, 1);
  h.sandbox.document.hasFocus = () => false;
  h.sandbox.dispatchEvent(new Event('blur'));
  assert.equal(h.frames.size, 0);
  assert.equal(listeners.size, 0);
  rows[0].unmount();
  edit('1', 'new');
  h.sandbox.document.hasFocus = () => true;
  h.sandbox.dispatchEvent(new Event('focus'));
  settle();
  h.flushFrames();
  assert.deepEqual(rows.map(row => row.drawn), [[], ['new']]);
  rows[1].unmount();
  assert.equal(listeners.size, 0);
});

test('10K panels share one paint per frame, skip hidden rows and read latest edits', () => {
  const {h, observers, state, mount, edit, settle} = fixture();
  state.canvasHeight = 10240;
  const rows = state.layers.slice(0, 4).map(mount);
  observers[0].notify(rows.map(row => ({target: row.target, isIntersecting: true})));
  assert.deepEqual(rows.map(row => row.drawn), [[], [], [], []], 'nothing paints synchronously');
  settle();
  assert.equal(h.frames.size, 1, 'one large paint queued per frame');
  h.flushFrames();
  assert.deepEqual(rows.map(row => row.drawn), [[0], [], [], []]);
  observers[0].notify([{target: rows[1].target, isIntersecting: false}]);
  edit('2', 'new');
  h.flushFrames();
  assert.deepEqual(rows.map(row => row.drawn), [[0], [], [], [3]], 'obsolete job leaves the FIFO immediately');
  assert.equal(h.frames.size, 0);
  settle();
  h.flushFrames();
  assert.deepEqual(rows.map(row => row.drawn), [[0], [], ['new'], [3]]);
  assert.equal(h.frames.size, 0);
  rows.forEach(row => row.unmount());
  assert.equal(h.frames.size, 0);
});

test('folder expansion shares one observer and remounts only paint current visible cels', () => {
  const {h, observers, listeners, state, mount, settle} = fixture();
  const rows = state.layers.map(mount);
  assert.equal(observers.length, 1);
  const [observer] = observers;
  const entry = (row, isIntersecting=true) => ({target:row.target, isIntersecting});
  assert.equal(observer.targets.size, 100);
  observer.notify([entry(rows[0]), entry(rows[1]), entry(rows[2]), entry(rows[1],false)]);
  assert.equal(listeners.size, 2);
  rows.slice(1).forEach(row => row.unmount());
  assert.equal(observer.targets.size, 1);
  state.layers = state.layers.map((l,i) => i===2 ? {...l,frames:{1:[{id:'edited', points:[]}]}} : l);
  const reopened = state.layers.slice(1).map(mount);
  assert.equal(observers.length, 1);
  observer.notify([entry(rows[2]), entry(reopened[1]), entry(rows[0])]);
  assert.equal(listeners.size, 2);
  settle();
  assert.deepEqual(rows[0].drawn, [0]);
  assert.deepEqual(rows[2].drawn, []);
  assert.deepEqual(reopened[0].drawn, []);
  assert.deepEqual(reopened[1].drawn, ['edited']);
  rows[0].unmount();
  reopened.forEach(row => row.unmount());
  assert.equal(observer.targets.size, 0);
  assert.equal(listeners.size, 0);
  assert.equal(h.timers.size + h.idles.size + h.frames.size, 0);
});

test('pen-up edits coalesce behind quiet+idle and never paint mid-stroke', () => {
  const {h, observers, state, mount, edit, settle} = fixture();
  const [row] = [mount(state.layers[0])];
  observers[0].notify([{target: row.target, isIntersecting: true}]);
  settle();
  assert.deepEqual(row.drawn, [0]);

  // Rajada de pen-ups: um único repaint, com o estado mais novo.
  edit('0', 'a');
  h.advance(50);
  edit('0', 'b');
  h.advance(50);
  h.idle();
  assert.deepEqual(row.drawn, [0], 'quiet restarted by the second edit');
  h.advance(40);
  h.idle();
  assert.deepEqual(row.drawn, [0, 'b'], 'intermediate edit never painted');

  // Caneta no papel: thumbnail espera, mesmo passado o teto.
  h.sandbox.__celsketchDrawing = true;
  edit('0', 'c');
  h.advance(5000);
  h.idle();
  assert.deepEqual(row.drawn, [0, 'b']);
  h.sandbox.__celsketchDrawing = false;
  settle();
  assert.deepEqual(row.drawn, [0, 'b', 'c']);
  row.unmount();
});

test('same layer in two panels paints once and copies the shared thumbnail', () => {
  const {h, observers, state, mount, edit, settle} = fixture();
  const rows = [mount(state.layers[0]), mount(state.layers[0])];
  observers[0].notify(rows.map(row => ({target: row.target, isIntersecting: true})));
  settle();
  assert.deepEqual(rows.map(row => row.drawn), [[0], []], 'only one panel replays the strokes');
  assert.deepEqual(rows.map(row => row.copies()), [0, 1], 'the sibling copies the published canvas');

  edit('0', 'new');
  settle();
  assert.deepEqual(rows.map(row => row.drawn), [[0, 'new'], []], 'edit also paints once');
  assert.deepEqual(rows.map(row => row.copies()), [0, 1], 'the other panel waits for a separate idle slice');
  h.advance(8);
  h.idle();
  assert.deepEqual(rows.map(row => row.drawn), [[0, 'new'], []], 'no replay on the next slice');
  assert.deepEqual(rows.map(row => row.copies()), [0, 2]);
  assert.equal(h.timers.size + h.idles.size, 0, 'no waiter left polling');
  rows.forEach(row => row.unmount());
});

function loadingImage() {
  const image = new EventTarget();
  image.complete = false;
  image.finish = type => {
    image.complete = true;
    image.dispatchEvent(new Event(type));
  };
  return image;
}

test('a decoding image suspends dense replay in order without redrawing the prefix', () => {
  const image = loadingImage();
  const {h, observers, state, mount} = fixture(() => image);
  const marks = Array.from({length: 48}, (_, id) => ({id, points: []}));
  const picture = {id: 'image', tool: 'image', imageDataUrl: 'a', points: []};
  const strokes = state.layers[0].frames[1] = [marks[0], picture, ...marks.slice(1)];
  const row = mount(state.layers[0]);
  observers[0].notify([{target: row.target, isIntersecting: true}]);
  h.idle();
  assert.deepEqual(row.drawn, [0], 'later marks must wait for the image');
  assert.equal(h.idles.size + h.timers.size, 0);
  image.finish('load');
  assert.deepEqual(row.drawn, [0], 'load itself does not paint');
  // Force one mark per idle slice.
  let clock = 0;
  h.sandbox.performance.now = () => clock++;
  h.idle();
  assert.deepEqual(row.drawn, [0, 'image']);
  for (const _ of marks) h.idle();
  assert.deepEqual(row.drawn, strokes.map(mark => mark.id));
  assert.equal(h.idles.size, 0);
  row.unmount();
});

test('image errors unblock later marks and obsolete loads never wake a row', () => {
  const images = [loadingImage(), loadingImage(), loadingImage()];
  const {h, observers, state, mount, edit, settle} = fixture(url => images[url]);
  const picture = id => ({id, tool: 'image', imageDataUrl: String(id), points: []});
  state.layers[0].frames[1] = [picture(0), {id:'ink', points:[]}, picture(1)];
  const row = mount(state.layers[0]);
  observers[0].notify([{target: row.target, isIntersecting: true}]);
  h.idle();
  images[0].finish('error');
  h.idle();
  assert.equal(row.drawn.at(-1), 'ink');
  edit('0', 'replacement');
  images[1].finish('load');
  assert.equal(h.idles.size, 0, 'obsolete load cannot bypass quiet time');
  settle();
  assert.equal(row.drawn.at(-1), 'replacement');
  assert.equal(h.idles.size, 0);
  row.unmount();
  state.layers[0].frames[1] = [picture(2)];
  const other = mount(state.layers[0]);
  observers[0].notify([{target: other.target, isIntersecting: true}]);
  h.idle();
  other.unmount();
  images[2].finish('error');
  assert.equal(h.idles.size, 0);
});

test('hiding the painter releases its unfinished claim for another panel', () => {
  const image = loadingImage();
  const {h, observers, state, mount} = fixture(() => image);
  state.layers[0].frames[1] = [{id:'picture', tool:'image', imageDataUrl:'a', points:[]}];
  const first = mount(state.layers[0]), second = mount(state.layers[0]);
  observers[0].notify([first, second].map(row => ({target:row.target, isIntersecting:true})));
  h.idle();
  observers[0].notify([{target:first.target, isIntersecting:false}]);
  image.finish('load');
  h.advance(60);
  h.idle();
  assert.deepEqual(second.drawn, ['picture']);
  assert.deepEqual(first.drawn, []);
  first.unmount();
  second.unmount();
});
