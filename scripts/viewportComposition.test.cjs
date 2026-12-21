const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./deferredHarness.cjs');

test('viewport composition shares the default projection only within one paint', () => {
  const h = harness();
  const { viewportLayer } = h.load('../src/components/canvas/infiniteView.ts');
  let builds = 0;
  const { createLayerPainter } = h.load('../src/components/stage/createLayerPainter.ts', {
    './pageProjection': h.load('../src/components/stage/pageProjection.ts'),
    '../canvas/infiniteView': {
      viewportLayer(...args) { builds++; return viewportLayer(...args); }
    },
    './layerPresentation': { layerPresentation: () => () => {} },
    '../../utils/canvasRenderer': {
      getInterpolatedLayerTransform: h.load('../src/utils/layerState.ts').getInterpolatedLayerTransform,
      getEffectiveFrameStrokes: layer => layer.frames[1],
      getEffectiveCelSourceFrame: () => 1
    }
  });
  const views = [];
  function compose(zoom, panX) {
    const viewport = {
      a: zoom, b: 0, c: 0, d: zoom, e: panX, f: 0,
      translate() { return this; }, rotate() { return this; }, scale() { return this; }
    };
    const draw = createLayerPainter({
      scene: { currentFrame: 1, activeLayerId: 'a' },
      gesture: { liquifySessionRef: { current: null } },
      bucket: {}, surfaces: {}, transformState: {}
    }, {
      viewport, worldWidth: 4000, worldHeight: 3000,
      getCachedLayerBitmap(key, strokes, tint, view) { views.push(view); return {}; }
    });
    return (id, opacity, keyframes) => draw({}, {
      id, opacity, keyframes, frames: { 1: [{ tool: 'pencil' }] }
    }, 'source-over', false);
  }
  const draw = compose(.5, 0);
  draw('a', 1);
  for (let i = 1; i < 32; i++) draw('layer-' + i, .3);
  assert.equal(builds, 1);
  assert.ok(views[0]);
  assert.equal(views[1], views[0]);
  for (const change of [{ x: 1 }, { y: 1 }, { scale: 2 }, { rotation: 45 }]) {
    draw('animated', 1, { 1: { x: 0, y: 0, rotation: 0, scale: 1, ...change } });
    assert.notEqual(views.at(-1), views[0]);
  }
  draw('c', 1);
  assert.equal(builds, 5);
  assert.equal(views.at(-1), views[0]);
  compose(.5, 20)('a', 1);
  assert.notEqual(views.at(-1).key, views[0].key);
  compose(.75, 0)('a', 1);
  assert.notEqual(views.at(-1).key, views[0].key);
});
