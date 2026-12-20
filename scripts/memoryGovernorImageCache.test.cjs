const { test } = require('node:test');
const assert = require('node:assert/strict');
const gov = require('../src/utils/memoryGovernor.ts');
const { getCachedImage, imageCacheStats, retainSceneImages } = require('../src/utils/layerResolver.ts');

const MiB = 1024 * 1024;

// imageCache sob o governador: fatia própria, LRU e perfil eco.
// Separado de memoryGovernor.test.cjs (teto de linhas do audit).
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
  t.after(() => { gov.cancelMemoryEnforce(); retainSceneImages([[]]); global.Image = original; });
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
  t.after(() => { gov.cancelMemoryEnforce(); retainSceneImages([[]]); global.Image = original; });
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
  t.after(() => { gov.setMemoryProfile(null); gov.cancelMemoryEnforce(); retainSceneImages([[]]); global.Image = original; });
  gov.setMemoryProfile('eco');
  assert.equal(gov.memoryBudgetBytes(), 320 * MiB);
  getCachedImage('img:2000x2000:eco-a');
  getCachedImage('img:2000x2000:eco-b');
  assert.equal(imageCacheStats().capBytes, 24 * MiB);
  assert.equal(imageCacheStats().count, 1);
  assert.ok(imageCacheStats().bytes <= 24 * MiB);
});
