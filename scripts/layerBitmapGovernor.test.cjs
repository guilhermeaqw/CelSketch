const { test } = require('node:test');
const assert = require('node:assert/strict');
const gov = require('../src/utils/memoryGovernor.ts');
const { layerCacheCapacity, playbackCacheLayout, studyPreviewSize } = require('../src/utils/bitmapBudget.ts');
const { cachedLayer, exposeStageBitmaps } = require('../src/utils/layerHistoryCache.ts');

const MiB = 1024 ** 2;

function setup(t, profile) {
  const previous = global.document;
  global.document = { createElement: () => ({
    width: 300, height: 150, getContext: () => ({ clearRect() {}, drawImage() {} })
  }) };
  gov.setMemoryProfile(profile);
  const cache = new Map();
  const unmount = exposeStageBitmaps(cache);
  t.after(() => {
    unmount();
    gov.setMemoryProfile(null);
    gov.cancelMemoryEnforce();
    global.document = previous;
  });
  return cache;
}

test('explicit Eco limits apply even before the scene switches modes', t => {
  setup(t, 'eco');
  assert.equal(layerCacheCapacity(1, 1, false), 8);
  assert.equal(layerCacheCapacity(2048, 2048, false), 2);
  assert.equal(playbackCacheLayout(1920, 1080, false).cw, 960);
  assert.equal(studyPreviewSize(2000, false), 1024);
  gov.setMemoryProfile('alto');
  assert.equal(layerCacheCapacity(2048, 2048, false), 8);
  assert.equal(layerCacheCapacity(2048, 2048, true), 2);
});

for (const profile of ['eco', 'normal']) {
  test(profile + ' | mixed resolutions release oversized old surfaces and keep fitting ones', t => {
    const cache = setup(t, profile);
    const draw = (key, w, h) => cachedLayer(cache, key, [{}], w, h, 0,
      layerCacheCapacity(w, h, false), false, () => {});
    for (const [w,h] of [[3840,2160],[7680,4320],[10240,5760]]) {
      const large = draw('large', w, h);
      const small = draw('small', 1024, 1024);
      const budget = gov.memorySliceBytes('layerBitmaps');
      assert.equal(large.width, w*h*4 + 4*MiB > budget ? 0 : w);
      assert.equal(small.width, 1024);
      assert.ok(gov.memoryReport().totalBytes <= budget);
    }
  });

  test(profile + ' | repeated equal-cost scan retains all but one working slot', t => {
    const cache = setup(t, profile);
    t.mock.method(performance, 'now', () => 0);
    const rows = Array.from({length: 58}, () => [{},{}]);
    const capacity = layerCacheCapacity(1536, 1024, false);
    let paints = 0;
    const draw = () => rows.forEach((strokes,i) => cachedLayer(cache, i + ':base',
      strokes, 1536, 1024, 0, capacity, false, () => paints++));
    draw();
    paints = 0;
    draw();
    assert.equal(paints, 2 * (rows.length - capacity + 1));
    assert.equal(cache.size, capacity);
  });
}

test('same slot growth requests idle work, hits and equal size replacements do not', t => {
  const cache = setup(t, 'normal');
  const requests = () => gov.memoryGovernorStats().requests;
  const draw = (key, side, strokes) => cachedLayer(cache, key, strokes, side, side, 0, 1, false, () => {});
  draw('a', 512, [{}]);
  const before = requests();
  const strokes = [{}];
  draw('b', 2048, strokes);
  draw('b', 2048, strokes);
  draw('c', 2048, [{}]);
  assert.equal(requests(), before + 1);
});

test('only checkpoint bytes are evictable, even after base and checkpoint share a cache', t => {
  const cache = setup(t, 'normal');
  cachedLayer(cache, 'a:base', Array.from({length:20}, () => ({})), 1024, 1024, 0, 8, true, () => {});
  const report = gov.memoryReport();
  assert.equal(report.evictableBytes, 4 * MiB);
  assert.equal(report.observeOnlyBytes, 4 * MiB);
  assert.equal(report.totalBytes, 8 * MiB);
});

test('rotation shrinks the old axis before growing the other', t => {
  const cache = setup(t, 'normal');
  let peak = 0;
  global.document.createElement = () => new Proxy({ getContext: () => ({ clearRect() {} }) }, {
    set(target, key, value) {
      target[key] = value;
      peak = Math.max(peak, target.width * target.height || 0);
      return true;
    }
  });
  for (const [w,h] of [[1024,8192],[8192,1024],[1024,8192]]) {
    cachedLayer(cache, 'a', [{}], w, h, 0, 1, false, () => {});
  }
  assert.equal(peak, 1024 * 8192);
});

test('idle eviction resumes below the ceiling until the low watermark', t => {
  setup(t, 'normal');
  let bytes = 650 * MiB;
  t.after(gov.registerGovernedCache({
    id: 'pressure', priority: 1, estimateBytes: () => bytes,
    evict(amount) { bytes -= amount; return amount; }
  }));
  let time = 0;
  const first = gov.enforceMemoryBudget({ sliceMs: 2, now: () => time++ });
  assert.equal(first.deferred, true);
  assert.equal(first.afterBytes, 634 * MiB);
  const second = gov.enforceMemoryBudget({ sliceMs: 10, now: () => 0 });
  assert.equal(second.afterBytes, gov.memoryLowWatermarkBytes());
  assert.equal(second.deferred, false);
});

test('502 layers keep the active cel within the Eco slice across repeated scans', t => {
  const cache = setup(t, 'eco');
  const rows = Array.from({ length: 502 }, () => [{}, {}]);
  const capacity = layerCacheCapacity(1536, 1024, true);
  let activePaints = 0;
  for (let pass = 0; pass < 3; pass++) {
    rows.forEach((strokes, i) => {
      cachedLayer(cache, i + ':base', strokes, 1536, 1024, 0, capacity, i === 0,
        () => { if (!i) activePaints++; }, '0:base');
      assert.ok(cache.size <= capacity);
    });
    assert.ok(gov.memoryReport().totalBytes <= gov.memorySliceBytes('layerBitmaps'));
  }
  assert.equal(activePaints, 2);
});
