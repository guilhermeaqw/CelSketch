const { test } = require('node:test');
const assert = require('node:assert/strict');
const gov = require('../src/utils/memoryGovernor.ts');
const { getCachedImage, imageCacheStats, retainSceneImages } = require('../src/utils/layerResolver.ts');
const { exposeStageBitmaps } = require('../src/utils/layerHistoryCache.ts');

const MiB = 1024 * 1024;

test('budgets and slices: eco 320, normal 640, alto 768, every cache has a slice', () => {
  assert.deepEqual(gov.MEMORY_BUDGET_MIB, { eco: 320, normal: 640, alto: 768 });
  // Fatias são teto por cache, não reserva: normal/alto sobrecomprometem de
  // propósito (os caches não lotam ao mesmo tempo) e o teto global quem
  // impõe é o despejo por prioridade. Nenhuma fatia antiga encolheu.
  assert.deepEqual(gov.MEMORY_SLICES_MIB.normal,
    { image: 48, filtered: 256, layerBitmaps: 96, playback: 200, preview: 16, bands: 64, brushTips: 16 });
  assert.deepEqual(gov.MEMORY_SLICES_MIB.eco,
    { image: 24, filtered: 96, layerBitmaps: 32, playback: 48, preview: 8, bands: 32, brushTips: 8 });
  const ecoSlices = Object.values(gov.MEMORY_SLICES_MIB.eco).reduce((a, b) => a + b, 0);
  assert.ok(ecoSlices < gov.MEMORY_BUDGET_MIB.eco, 'eco slices ' + ecoSlices);
  assert.equal(gov.memorySliceBytes('image', 'normal'), 48 * MiB);
  assert.equal(gov.memorySliceBytes('image', 'eco'), 24 * MiB);
  assert.equal(gov.memorySliceBytes('filtered', 'normal'), 256 * MiB);
  assert.equal(gov.memorySliceBytes('playback', 'normal'), 200 * MiB);
  assert.equal(gov.memorySliceBytes('bands', 'normal'), 64 * MiB);
});

function fakeCache(id, priority, mib, options = {}) {
  const state = { bytes: mib * MiB, evictCalls: [] };
  const unregister = gov.registerGovernedCache({
    id, priority, observeOnly: options.observeOnly,
    estimateBytes: () => state.bytes,
    evict: options.evict ?? (need => {
      state.evictCalls.push(need);
      const freed = Math.min(need, state.bytes);
      state.bytes -= freed;
      return freed;
    })
  });
  return { state, unregister };
}

test('pressure evicts lowest priority first, stops at budget, spares observe-only', () => {
  const low = fakeCache('test-low', 10, 400);
  const high = fakeCache('test-high', 20, 300);
  const observed = fakeCache('test-observed', 5, 100, { observeOnly: true });
  try {
    const before = gov.memoryReport();
    assert.equal(before.overBytes, 160 * MiB);
    const result = gov.enforceMemoryBudget();
    assert.deepEqual(result.evicted, [{ id: 'test-low', freedBytes: 160 * MiB }]);
    assert.equal(low.state.bytes, 240 * MiB);
    assert.equal(high.state.evictCalls.length, 0);
    assert.equal(observed.state.bytes, 100 * MiB);
    assert.equal(gov.memoryReport().overBytes, 0);
  } finally {
    low.unregister(); high.unregister(); observed.unregister();
  }
});

test('observe mode reports pressure without evicting; broken caches are isolated', () => {
  const broken = fakeCache('test-broken', 1, 700, { evict: () => { throw new Error('boom'); } });
  const low = fakeCache('test-low2', 10, 100);
  try {
    gov.setMemoryGovernorObserveOnly(true);
    const observed = gov.enforceMemoryBudget();
    assert.equal(observed.observeOnly, true);
    assert.deepEqual(observed.evicted, []);
    assert.ok(observed.overBytes > 0);
    gov.setMemoryGovernorObserveOnly(false);
    const result = gov.enforceMemoryBudget();
    // Broken cache throws and is skipped; the next cache still evicts.
    assert.deepEqual(result.evicted, [{ id: 'test-low2', freedBytes: 100 * MiB }]);
  } finally {
    gov.setMemoryGovernorObserveOnly(false);
    broken.unregister(); low.unregister();
  }
});

test('layer history pressure evicts checkpoints only, never base bitmaps', () => {
  const checkpoint = { checkpoint: true, canvas: { width: 4000, height: 4000 } };
  const base = { canvas: { width: 4000, height: 4000 } };
  const cache = new Map([['a:1:base:history', checkpoint], ['a:1:base', base]]);
  const unexpose = exposeStageBitmaps(cache);
  const pressure = fakeCache('test-pressure', 5, 700, { observeOnly: true });
  try {
    const result = gov.enforceMemoryBudget();
    assert.ok(result.evicted.some(row => row.id === 'layerHistory' && row.freedBytes === 4000 * 4000 * 4));
    assert.equal(cache.has('a:1:base:history'), false);
    assert.equal(checkpoint.canvas.width, 0);
    assert.equal(cache.get('a:1:base'), base);
    assert.equal(base.canvas.width, 4000);
  } finally {
    pressure.unregister(); unexpose();
  }
});

// Fake decoded images: "img:WxH:id" decodes immediately, "defer:WxH:id"
// only reports dimensions when the test fires its load event.
class FakeImage {
  complete = false; naturalWidth = 0; naturalHeight = 0; listeners = {};
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  removeEventListener() {}
  set src(url) {
    this.url = url;
    const [, mode, w, h] = url.match(/^(img|defer):(\d+)x(\d+):/);
    this.pending = [Number(w), Number(h)];
    if (mode === 'img') this.finishLoad();
  }
  finishLoad() {
    [this.naturalWidth, this.naturalHeight] = this.pending;
    this.complete = true;
    for (const fn of this.listeners.load ?? []) fn();
  }
}

test('imageCache caps decoded bytes at the 48 MiB slice, evicting LRU', t => {
  const original = global.Image;
  global.Image = FakeImage;
  t.after(() => { retainSceneImages([[]]); global.Image = original; });
  const images = ['a', 'b', 'c', 'd', 'e'].map(id => getCachedImage(`img:2000x2000:${id}`));
  const stats = imageCacheStats();
  assert.equal(stats.capBytes, 48 * MiB);
  assert.ok(stats.bytes <= 48 * MiB, 'bytes ' + stats.bytes);
  assert.equal(stats.count, 3);
  assert.equal(getCachedImage('img:2000x2000:e'), images[4]);
  assert.notEqual(getCachedImage('img:2000x2000:a'), images[0]);
});

test('imageCache accounts bytes on load and keeps a single oversized image', t => {
  const original = global.Image;
  global.Image = FakeImage;
  t.after(() => { retainSceneImages([[]]); global.Image = original; });
  const deferred = ['a', 'b', 'c', 'd'].map(id => getCachedImage(`defer:2000x2000:${id}`));
  assert.equal(imageCacheStats().bytes, 0);
  for (const img of deferred) img.finishLoad();
  assert.ok(imageCacheStats().bytes <= 48 * MiB);
  assert.equal(imageCacheStats().count, 3);
  retainSceneImages([[]]);
  const huge = getCachedImage('img:8000x4000:huge');
  assert.equal(getCachedImage('img:8000x4000:huge'), huge);
  assert.equal(imageCacheStats().count, 1);
  assert.equal(imageCacheStats().bytes, 8000 * 4000 * 4);
});

test('eco profile shrinks the image slice to 24 MiB', t => {
  const original = global.Image;
  global.Image = FakeImage;
  t.after(() => { gov.setMemoryProfile(null); retainSceneImages([[]]); global.Image = original; });
  gov.setMemoryProfile('eco');
  assert.equal(gov.memoryBudgetBytes(), 320 * MiB);
  getCachedImage('img:2000x2000:eco-a');
  getCachedImage('img:2000x2000:eco-b');
  assert.equal(imageCacheStats().capBytes, 24 * MiB);
  assert.equal(imageCacheStats().count, 1);
  assert.ok(imageCacheStats().bytes <= 24 * MiB);
});
