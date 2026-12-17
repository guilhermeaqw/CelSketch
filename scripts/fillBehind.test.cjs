const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === '../../utils/canvasRenderer') {
      const source = 'export function renderStroke(ctx, stroke) { ctx.draw(stroke); }';
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
    }
    return next(name.startsWith('.') && !name.endsWith('.ts') ? name + '.ts' : name, context);
  }
});
const { createStrokeSlice } = require('../src/store/slices/strokeSlice.ts');
const { resolveEffectiveStrokes } = require('../src/store/storeHelpers.ts');
const { getCachedImage } = require('../src/utils/layerResolver.ts');
hooks.deregister();

global.Image = class { complete = false; naturalWidth = 0; naturalHeight = 0; };
const fill = { tool: 'image', imageDataUrl: 'new', points: [] };
const image = url => ({ tool: 'image', imageDataUrl: url, points: [] });
const erase = { tool: 'eraser', points: [] };
const png = 'data:image/png;base64,AAAA';

function editor(frames, options = {}) {
  const alerts = [], drawn = [];
  global.window = { alert: message => alerts.push(message) };
  global.document = { createElement: () => ({
    getContext: () => ({
      draw: st => drawn.push(st),
      getImageData: () => ({ data: [0, 0, 0, options.alpha ?? 255] }),
      isContextLost: () => options.lost
    }),
    toDataURL: () => options.png ?? png
  }) };
  const initial = {
    layers: frames.map(strokes => ({ id: 'a', type: 'drawing', frames: { 1: strokes } })),
    activeLayerId: 'a', selectedLayerIds: ['a'], currentFrame: 1, canvasWidth: 1, canvasHeight: 1,
    undoStack: [], redoStack: [{}], isDirty: false
  };
  let result;
  const actions = createStrokeSlice(update => { result = update(initial); });
  function apply(behind = true) {
    const applied = actions.addStroke(fill, behind);
    assert.equal(applied, result !== initial);
    return result;
  }
  return { initial, alerts, drawn, apply };
}

test('pending image cancels even with visible pixels, retry commits once', () => {
  const source = image('pending');
  const e = editor([[source, erase]]);
  const cached = getCachedImage('pending');
  assert.equal(e.apply(), e.initial);
  assert.match(e.alerts[0], /cancelado/);
  assert.deepEqual(e.drawn, []);
  Object.assign(cached, { complete: true, naturalWidth: 1, naturalHeight: 1 });
  const result = e.apply();
  assert.deepEqual(e.drawn, [source, erase]);
  assert.equal(result.layers[0].frames[1][0], fill);
  assert.equal(result.layers[0].frames[1][1].imageDataUrl, png);
  assert.equal(result.undoStack.length, 1);
  assert.equal(result.undoStack[0].layers, e.initial.layers);
  assert.deepEqual(result.redoStack, []);
});

test('broken image cancels all duplicate layer edits even for a transparent canvas', () => {
  getCachedImage('broken').complete = true;
  const e = editor([[erase], [image('broken'), { tool: 'erase_poly' }]], { alpha: 0 });
  assert.equal(e.apply(), e.initial);
  assert.equal(e.alerts.length, 1);
});

test('pending stamp overlay cancels before rendering', () => {
  const stamp = { frames: [], overlays: [{ frames: ['overlay'] }] };
  const e = editor([[{ ...erase, pressureMapping: { stamp } }]]);
  assert.equal(e.apply(), e.initial);
  assert.equal(e.alerts.length, 1);
});

test('lost context and invalid PNG preserve the original state', t => {
  t.mock.method(console, 'warn', () => {});
  for (const options of [{ lost: true, alpha: 0 }, { png: 'data:,' }]) {
    const e = editor([[erase]], options);
    assert.equal(e.apply(), e.initial);
    assert.equal(e.alerts.length, 1);
  }
});

test('without erasing no decode is needed, fully erased content accepts the fill', () => {
  const source = image('unloaded');
  const e = editor([[source]]);
  assert.deepEqual(e.apply().layers[0].frames[1], [fill, source]);
  assert.deepEqual(e.drawn, []);
  assert.deepEqual(editor([[erase]], { alpha: 0 }).apply().layers[0].frames[1], [fill]);
});

test('finite fill behind retains the stretched drawing through the remaining exposure', () => {
  const ink = { id: 'ink', tool: 'brush', points: [{ x: 0, y: 0 }] };
  for (const strokes of [[ink], [ink, erase]]) {
    const e = editor([strokes]);
    e.initial.currentFrame = 2;
    e.initial.infiniteCanvas = false;
    Object.assign(e.initial.layers[0], { holdFrames: false, celDurations: { 1: 3 } });
    const before = structuredClone(e.initial.layers);
    const result = e.apply();
    const layer = result.layers[0];
    assert.deepEqual(result.undoStack[0].layers, before);
    assert.equal(layer.frames[1], strokes);
    const edited = layer.frames[2];
    assert.equal(edited.length, 2);
    assert.equal(edited[0], fill);
    if (strokes.includes(erase)) {
      assert.deepEqual(e.drawn.map(st => st.tool), ['brush', 'eraser']);
      assert.equal(edited[1].imageDataUrl, png);
    } else {
      assert.deepEqual(edited[1], { ...ink, id: edited[1].id });
      assert.notEqual(edited[1].id, ink.id);
    }
    assert.equal(resolveEffectiveStrokes(layer, 3), edited);
    assert.deepEqual(resolveEffectiveStrokes(layer, 4), []);
  }
});

test('infinite canvas preserves off-frame ink and history before rasterizing either erase tool', () => {
  const ink = { tool: 'brush', points: [{ x: -500, y: 50 }] };
  for (const tool of ['eraser', 'erase_poly']) {
    for (const frame of [1, 2]) {
      const strokes = [ink, { tool, points: [] }];
      const e = editor([strokes]);
      e.initial.infiniteCanvas = true;
      e.initial.currentFrame = frame;
      e.initial.layers[0].celDurations = { 1: 3 };
      const before = structuredClone(e.initial);
      assert.equal(e.apply(), e.initial);
      assert.deepEqual(e.initial, before);
      assert.deepEqual(e.drawn, []);
      assert.equal(e.alerts.length, 1);
      assert.match(e.alerts[0], /cancelado.*canvas infinito/);
    }
  }
  const safe = editor([[ink]]);
  safe.initial.infiniteCanvas = true;
  assert.deepEqual(safe.apply().layers[0].frames[1], [fill, ink]);
  const front = editor([[ink, erase]]);
  front.initial.infiniteCanvas = true;
  assert.deepEqual(front.apply(false).layers[0].frames[1], [ink, erase, fill]);
  front.initial.layers[0].locked = true;
  assert.equal(front.apply(), front.initial);
});
