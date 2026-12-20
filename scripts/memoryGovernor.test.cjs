const { test } = require('node:test');
const assert = require('node:assert/strict');
const gov = require('../src/utils/memoryGovernor.ts');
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

test('pressure evicts lowest priority first, down to the low watermark, spares observe-only', () => {
  gov.cancelMemoryEnforce();
  const low = fakeCache('test-low', 10, 400);
  const high = fakeCache('test-high', 20, 300);
  const observed = fakeCache('test-observed', 5, 100, { observeOnly: true });
  try {
    const before = gov.memoryReport();
    assert.equal(before.overBytes, 160 * MiB);
    assert.equal(before.evictableBytes, 700 * MiB);
    assert.equal(before.observeOnlyBytes, 100 * MiB);
    assert.equal(before.lowWatermarkBytes, 544 * MiB, '85% of the 640 MiB budget');
    const result = gov.enforceMemoryBudget();
    // Hysteresis: 800 -> 544 MiB (low watermark), not just to the 640 budget,
    // so the next small growth does not trigger another eviction cycle.
    assert.deepEqual(result.evicted, [{ id: 'test-low', freedBytes: 256 * MiB }]);
    assert.equal(result.targetBytes, 544 * MiB);
    assert.equal(result.deferred, false);
    assert.equal(low.state.bytes, 144 * MiB);
    assert.equal(high.state.evictCalls.length, 0);
    assert.equal(observed.state.bytes, 100 * MiB);
    assert.equal(gov.memoryReport().totalBytes, 544 * MiB);
    assert.equal(gov.memoryReport().overBytes, 0);
    // Growing back under the budget does not evict; only crossing it does.
    low.state.bytes += 64 * MiB;
    assert.deepEqual(gov.enforceMemoryBudget().evicted, []);
    low.state.bytes += 64 * MiB;
    assert.ok(gov.enforceMemoryBudget().evicted.length > 0);
    assert.ok(gov.memoryReport().totalBytes <= 544 * MiB);
  } finally {
    low.unregister(); high.unregister(); observed.unregister();
  }
});

test('observe mode reports pressure without evicting; broken caches are isolated', () => {
  gov.cancelMemoryEnforce();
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

test('accounting credits the measured delta, not what evict() claims', () => {
  gov.cancelMemoryEnforce();
  // Liar: claims it freed everything, actually frees 10 MiB. The governor
  // must keep going to the next cache instead of stopping over budget.
  const liar = fakeCache('test-liar', 10, 400, {
    evict: () => { liar.state.bytes -= 10 * MiB; return 9999 * MiB; }
  });
  const honest = fakeCache('test-honest', 20, 400);
  try {
    const result = gov.enforceMemoryBudget();
    assert.deepEqual(result.evicted, [
      { id: 'test-liar', freedBytes: 10 * MiB },
      { id: 'test-honest', freedBytes: 246 * MiB }
    ]);
    assert.ok(gov.memoryReport().totalBytes <= 544 * MiB);
  } finally {
    liar.unregister(); honest.unregister();
  }
  // Modest: frees everything, claims 0. Credit the delta and spare the
  // higher-priority cache.
  const modest = fakeCache('test-modest', 10, 400, {
    evict: need => { modest.state.bytes -= Math.min(need, modest.state.bytes); return 0; }
  });
  const spared = fakeCache('test-spared', 20, 400);
  try {
    const result = gov.enforceMemoryBudget();
    assert.deepEqual(result.evicted, [{ id: 'test-modest', freedBytes: 256 * MiB }]);
    assert.equal(spared.state.evictCalls.length, 0);
  } finally {
    modest.unregister(); spared.unregister();
  }
});

test('duplicate registration keeps both caches in the accounting', () => {
  gov.cancelMemoryEnforce();
  const a = fakeCache('test-dup', 10, 100);
  const b = fakeCache('test-dup', 10, 50);
  try {
    const row = gov.memoryReport().caches.find(c => c.id === 'test-dup');
    assert.equal(row.bytes, 150 * MiB, 'second registration must not erase the first');
    a.unregister();
    assert.equal(gov.memoryReport().caches.find(c => c.id === 'test-dup').bytes, 50 * MiB);
  } finally {
    a.unregister(); b.unregister();
  }
  assert.equal(gov.memoryReport().caches.find(c => c.id === 'test-dup'), undefined);
});

test('idle slice is chunked and defers when its time budget ends', () => {
  gov.cancelMemoryEnforce();
  const low = fakeCache('test-slice', 10, 800);
  try {
    // No time in the slice: nothing evicts, work is deferred to next idle.
    const starved = gov.enforceMemoryBudget({ sliceMs: 0, now: () => 0 });
    assert.equal(starved.deferred, true);
    assert.deepEqual(starved.evicted, []);
    assert.equal(low.state.bytes, 800 * MiB);
    // With time, evict() is asked in bounded chunks, aggregated in the result.
    const result = gov.enforceMemoryBudget({ sliceMs: 10000, now: () => 0 });
    assert.equal(result.deferred, false);
    assert.ok(low.state.evictCalls.length > 1, 'chunked calls: ' + low.state.evictCalls.length);
    assert.ok(low.state.evictCalls.every(need => need <= gov.MEMORY_IDLE_CHUNK_BYTES));
    assert.deepEqual(result.evicted, [{ id: 'test-slice', freedBytes: 256 * MiB }]);
  } finally {
    low.unregister();
  }
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('requestMemoryEnforce never evicts synchronously; painting postpones it', async () => {
  gov.cancelMemoryEnforce();
  const low = fakeCache('test-idle', 10, 800);
  try {
    const statsBefore = gov.memoryGovernorStats();
    gov.requestMemoryEnforce();
    assert.equal(low.state.bytes, 800 * MiB, 'no eviction in the caller stack (paint/pen-up)');
    await Promise.resolve();
    assert.equal(low.state.bytes, 800 * MiB, 'no eviction in a microtask either');
    // Continued painting keeps requesting: each request pushes the eviction
    // past the quiet period, so it cannot land mid-stroke.
    await sleep(gov.MEMORY_IDLE_QUIET_MS * 0.6);
    gov.requestMemoryEnforce();
    await sleep(gov.MEMORY_IDLE_QUIET_MS * 0.6);
    assert.equal(low.state.bytes, 800 * MiB, 'still painting: eviction postponed');
    // Quiet at last: the idle eviction runs and lands on the low watermark.
    await sleep(gov.MEMORY_IDLE_QUIET_MS);
    assert.equal(low.state.bytes, 544 * MiB);
    const stats = gov.memoryGovernorStats();
    assert.ok(stats.requests >= statsBefore.requests + 2);
    assert.ok(stats.coalescedRequests > statsBefore.coalescedRequests);
    assert.ok(stats.totalEvictedBytes >= statsBefore.totalEvictedBytes + 256 * MiB);
  } finally {
    gov.cancelMemoryEnforce();
    low.unregister();
  }
});

test('idle callback waits for real idle; activity during the wait defers again', async () => {
  gov.cancelMemoryEnforce();
  const idleCallbacks = [];
  global.requestIdleCallback = (fn, options) => { idleCallbacks.push({ fn, options }); return idleCallbacks.length; };
  global.cancelIdleCallback = () => {};
  const low = fakeCache('test-idle-cb', 10, 800);
  try {
    gov.requestMemoryEnforce();
    await sleep(gov.MEMORY_IDLE_QUIET_MS + 60);
    assert.equal(low.state.bytes, 800 * MiB, 'quiet passed but idle callback not fired yet');
    assert.equal(idleCallbacks.length, 1);
    assert.equal(idleCallbacks[0].options.timeout, gov.MEMORY_IDLE_TIMEOUT_MS);
    // Painting resumed while waiting for idle: firing the callback (even on
    // timeout) must not evict; it goes back to waiting for quiet.
    gov.requestMemoryEnforce();
    idleCallbacks.shift().fn({ didTimeout: true, timeRemaining: () => 0 });
    assert.equal(low.state.bytes, 800 * MiB);
    await sleep(gov.MEMORY_IDLE_QUIET_MS + 60);
    assert.equal(idleCallbacks.length, 1, 'rescheduled after the new quiet period');
    // Idle only by timeout = main thread busy the whole time (long stroke
    // with no cache growth, playback): defer instead of evicting mid-work.
    idleCallbacks.shift().fn({ didTimeout: true, timeRemaining: () => 0 });
    assert.equal(low.state.bytes, 800 * MiB, 'busy thread: eviction deferred');
    assert.equal(idleCallbacks.length, 1, 'waiting for a real idle period');
    idleCallbacks.shift().fn({ didTimeout: false, timeRemaining: () => 50 });
    assert.equal(low.state.bytes, 544 * MiB);
  } finally {
    gov.cancelMemoryEnforce();
    delete global.requestIdleCallback;
    delete global.cancelIdleCallback;
    low.unregister();
  }
});

test('setMemoryProfile schedules eviction instead of evicting synchronously', () => {
  gov.cancelMemoryEnforce();
  const low = fakeCache('test-profile', 10, 400);
  try {
    const result = gov.setMemoryProfile('eco');
    assert.equal(result.deferred, true);
    assert.deepEqual(result.evicted, []);
    assert.equal(low.state.bytes, 400 * MiB, 'profile change does not evict in the caller stack');
  } finally {
    gov.setMemoryProfile(null);
    gov.cancelMemoryEnforce();
    low.unregister();
  }
});

test('layer history pressure evicts checkpoints only, never base bitmaps', () => {
  gov.cancelMemoryEnforce();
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
