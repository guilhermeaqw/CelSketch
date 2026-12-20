const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./deferredHarness.cjs');

// Superfícies scratch do pincel (sketch/blur/onion) no governador e
// warmup de playback respeitando o teto eco.
class FakeImage {
  complete = false; naturalWidth = 0; naturalHeight = 0;
  set src(_url) {}
}
global.Image = FakeImage;
global.document = {
  createElement() {
    const canvas = { width: 0, height: 0 };
    canvas.getContext = () => ({
      setTransform() {}, clearRect() {}, createPattern: () => ({}),
      globalAlpha: 1, globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: true, filter: 'none'
    });
    return canvas;
  }
};
const surfaces = require('../src/utils/brushSurfaces.ts');
const gov = require('../src/utils/memoryGovernor.ts');

test('brush scratch: bytes counted once and evicted first under pressure, regrows on reuse', t => {
  t.after(() => gov.cancelMemoryEnforce());
  const sketch = surfaces.getSketchScratch(1024, 1024).canvas;
  const blur = surfaces.getReusableCanvas('A', 512, 512).canvas;
  const onion = surfaces.getOnionTintCanvas(800, 600).canvas;
  const expected = (1024 * 1024 + 512 * 512 + 800 * 600) * 4;
  assert.equal(surfaces.brushScratchBytes(), expected);
  const row = gov.memoryReport().caches.find(c => c.id === 'brushScratch');
  assert.ok(row, 'brushScratch registered');
  assert.equal(row.bytes, expected, 'single accounting, no double count');
  assert.equal(row.observeOnly, false);
  assert.equal(row.priority, 3, 'cheapest rebuild evicts before repaint caches');

  const pressure = gov.registerGovernedCache({
    id: 'test-scratch-pressure', priority: 1, observeOnly: true,
    estimateBytes: () => gov.memoryBudgetBytes()
  });
  try {
    gov.cancelMemoryEnforce();
    const result = gov.enforceMemoryBudget();
    assert.ok(result.evicted.some(e => e.id === 'brushScratch' && e.freedBytes === expected));
    assert.equal(surfaces.brushScratchBytes(), 0);
    assert.equal(sketch.width + blur.width + onion.width, 0);
  } finally {
    pressure();
  }

  // Conteúdo é transitório: o próximo uso recria o tamanho pedido.
  assert.equal(surfaces.getSketchScratch(300, 200).canvas.width, 300);
  assert.equal(surfaces.getReusableCanvas('A', 128, 64).canvas.height, 64);
  assert.equal(surfaces.getOnionTintCanvas(640, 480).canvas.width, 640);
  assert.equal(surfaces.brushScratchBytes(), (300 * 256 + 128 * 64 + 640 * 480) * 4);
});

test('playback warmup: eco mode uses the eco layout, not the normal slice', () => {
  const h = harness();
  const layouts = [], stored = [];
  h.sandbox.document = { createElement: () => ({
    width: 0, height: 0, getContext: () => ({ drawImage() {} })
  }) };
  const { schedulePlaybackWarmup } = h.load('../src/components/canvas/playbackWarmup.ts', {
    '../../utils/canvasRenderer': { renderFrameToCanvas() {} },
    '../../utils/bitmapBudget': {
      playbackCacheLayout: (w, ht, eco) => {
        layouts.push(eco);
        return eco
          ? { cw: 960, ch: 540, maxPlaybackFrames: 24 }
          : { cw: 1280, ch: 720, maxPlaybackFrames: 57 };
      }
    },
    '../../utils/renderQuality': { globalEcoMode: true },
    '../../utils/postProcessUtils': { hasActivePostProcess: () => false }
  });
  const cache = {
    prepare() {},
    canWarm: frame => !stored.includes(frame),
    storeWarm: frame => stored.push(frame)
  };
  const cancel = schedulePlaybackWarmup(cache, {
    layers: [], postProcess: {}, cameraViewMode: false, width: 1920, height: 1080,
    imageTick: 0, activeLayerId: 'l', currentFrame: 1, totalFrames: 8
  });
  h.advance(500);
  h.idle();
  assert.deepEqual(layouts, [true], 'warmup asked for the eco layout');
  assert.deepEqual(stored, [2]);
  cancel();
});
