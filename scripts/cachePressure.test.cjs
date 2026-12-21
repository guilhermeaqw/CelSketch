const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createIdleSliceScheduler } = require('../src/utils/memoryIdle.ts');
const gov = require('../src/utils/memoryGovernor.ts');
const cache = require('../src/utils/imageCache.ts');

for (const browser of [true, false]) {
  test('active pen defers cache eviction with ' + (browser ? 'idle callback' : 'timer fallback'), t => {
    const timers = [];
    const idle = [];
    let now = 0;
    let runs = 0;
    t.mock.method(performance, 'now', () => now);
    t.mock.method(global, 'setTimeout', fn => {
      timers.push(fn);
      return timers.length;
    });
    if (browser) global.requestIdleCallback = fn => idle.push(fn);
    t.after(() => {
      delete global.__celsketchDrawing;
      delete global.requestIdleCallback;
    });
    const scheduler = createIdleSliceScheduler({
      quietMs: 250, timeoutMs: 500, sliceMs: 8, maxDeferMs: 1000,
      runSlice() {
        runs++;
        return runs === 1;
      }
    });
    const fire = () => browser
      ? idle.shift()({ didTimeout: true, timeRemaining: () => 0 })
      : timers.shift()();
    scheduler.request();
    now = 250;
    timers.shift()();
    now += 2000;
    fire();
    assert.equal(runs, 1);
    global.__celsketchDrawing = true;
    now += 2000;
    fire();
    assert.equal(runs, 1);
    global.__celsketchDrawing = false;
    now += 250;
    timers.shift()();
    now += 2000;
    fire();
    assert.equal(runs, 2);
    assert.equal(scheduler.request(), false);
    scheduler.cancel();
  });
}

test('global pressure evicts the hidden image before the older visible image', t => {
  const original = global.Image;
  global.Image = class {
    naturalWidth = 2048;
    naturalHeight = 2048;
  };
  const release = cache.trackVisibleImages([{
    id: 'drawing', type: 'drawing', visible: true, opacity: 1,
    frames: { 1: [{ tool: 'image', imageDataUrl: 'visible' }] }
  }], 1);
  const unregister = gov.registerGovernedCache({
    id: 'pressure', priority: 1, observeOnly: true, estimateBytes: () => gov.memoryBudgetBytes()
  });
  t.after(() => {
    unregister();
    release();
    cache.retainSceneImages([[]]);
    gov.cancelMemoryEnforce();
    global.Image = original;
  });
  const visible = cache.getCachedImage('visible');
  cache.getCachedImage('hidden');
  const report = gov.enforceMemoryBudget();
  assert.equal(report.beforeBytes - report.afterBytes, 16 * 1024 * 1024);
  assert.equal(cache.imageCacheStats().count, 1);
  assert.equal(cache.getCachedImage('visible'), visible);
});
