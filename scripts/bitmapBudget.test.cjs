const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const { layerCacheCapacity, playbackCacheLayout, studyPreviewSize } = require('../src/utils/bitmapBudget.ts');

const MiB = 1024 ** 2;
test('clipping and blend stack borrows only idle playback space',()=>{
  const {paintingCapacity}=require('../src/utils/bitmapBudget.ts');
  assert.equal(paintingCapacity(2184,1920,false,0),12);
  assert.equal(paintingCapacity(2184,1920,false,200*MiB),6);
  assert.equal(paintingCapacity(2184,1920,false,168*MiB),8);
  assert.equal(paintingCapacity(2184,1920,true,0),2);
  assert.equal(paintingCapacity(10240,10240,false,0),1);
});
const modes = [
  { eco: true, layers: 32, entries: 8, playback: 48, edge: 960, study: 1024 },
  { eco: false, layers: 96, entries: 32, playback: 200, edge: 1280, study: 1536 }
];

// Check both safety and maximal utilization without allocating pixel buffers.
function checkCapacity(count, bytes, budget, limit) {
  assert.ok(Number.isInteger(count) && count >= 1 && count <= limit);
  if (bytes > budget) assert.equal(count, 1);
  else assert.ok(count * bytes <= budget);
  if (count < limit) assert.ok((count + 1) * bytes > budget);
}

for (const { eco, layers, entries, playback, edge, study } of modes) {
  const mode = eco ? 'Eco' : 'Normal';
  test(mode + ' | exact layer budget boundaries and oversized working bitmap', () => {
    const h = layers * 128;
    assert.equal(layerCacheCapacity(1, 1, eco), entries);
    assert.equal(layerCacheCapacity(1024, h, eco), 2);
    assert.equal(layerCacheCapacity(1025, h, eco), 1);
    assert.equal(layerCacheCapacity(2048, h, eco), 1);
    assert.equal(layerCacheCapacity(2049, h, eco), 1);
    assert.equal(layerCacheCapacity(32768, 32768, eco), 1);
  });

  test(mode + ' | playback frame cap, full HD, 8K and extreme aspect ratios', () => {
    assert.equal(playbackCacheLayout(1, 1, eco).maxPlaybackFrames, 120);
    for (const [w, h] of [[1920,1080], [7680,4320], [15360,8640]]) {
      assert.deepEqual(playbackCacheLayout(w, h, eco), {
        cw: edge, ch: eco ? 540 : 720, maxPlaybackFrames: eco ? 24 : 56
      });
    }
    assert.equal(playbackCacheLayout(1, Number.MAX_SAFE_INTEGER, eco).cw, 1);
    assert.equal(playbackCacheLayout(Number.MAX_SAFE_INTEGER, 1, eco).ch, 1);
  });

  test(mode + ' | deterministic stress across 25,000 canvas sizes and rotations', () => {
    let seed = 123456;
    function dimension() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor(2 ** (seed / 2 ** 32 * 17));
    }
    for (let i = 0; i < 25000; i++) {
      const w = dimension(), h = dimension();
      const count = layerCacheCapacity(w, h, eco);
      checkCapacity(count, w * h * 4, layers * MiB, entries);
      assert.equal(layerCacheCapacity(h, w, eco), count);
      const { cw, ch, maxPlaybackFrames } = playbackCacheLayout(w, h, eco);
      assert.ok(Number.isInteger(cw) && cw >= 1 && cw <= w);
      assert.ok(Number.isInteger(ch) && ch >= 1 && ch <= h);
      assert.equal(Math.max(cw, ch), Math.min(edge, Math.max(w, h)));
      assert.ok(Math.abs(cw * h - ch * w) <= Math.max(w, h));
      checkCapacity(maxPlaybackFrames, cw * ch * 4, playback * MiB, 120);
      assert.deepEqual(playbackCacheLayout(h, w, eco), { cw: ch, ch: cw, maxPlaybackFrames });
    }
  });

  test(mode + ' | study preview stays within its own RGBA budget', () => {
    assert.equal(studyPreviewSize(0, eco), 384);
    assert.equal(studyPreviewSize(384.1, eco), 385);
    assert.equal(studyPreviewSize(Number.MAX_SAFE_INTEGER, eco), study);
    for (let i = 0; i < 10000; i++) {
      const side = studyPreviewSize(i / 3, eco);
      assert.ok(Number.isInteger(side) && side >= 384);
      assert.ok(side * side * 4 <= (eco ? 4 : 9) * MiB);
    }
  });
}

// Load a fresh production cache per test. Only DOM creation and pixel processing
// are replaced; keys, byte accounting, eviction and disposal run unchanged.
function filteredCache() {
  const filename = require.resolve('../src/utils/filteredImageCache.ts');
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  const resize = (src, dst) => { dst.width = src.width; dst.height = src.height; };
  const imports = {
    './hsvUtils': { applyHslToCanvas: resize },
    './levelsUtils': { applyLevelsToCanvas: resize }
  };
  const api = {};
  const document = { createElement(tag) {
    assert.equal(tag, 'canvas');
    return { width: 300, height: 150 };
  }};
  new Function('exports', 'require', 'document', outputText)(api, id => imports[id], document);
  const get = (img, h = 1) => api.getFilteredImage(img, [{ h, s: 0, v: 0, colorize: false }], []);
  return Object.assign(get, { retain: api.retainFilteredImages });
}

test('filters | 256 MiB boundary, recency, oversized bypass and multi-eviction', () => {
  const get = filteredCache();
  const img = { width: 4096, height: 4096 };
  const frames = [1, 2, 3, 4].map(h => get(img, h));
  assert.strictEqual(get(img), frames[0]);
  const huge = { width: 8193, height: 8192 };
  assert.notStrictEqual(get(huge), get(huge));
  assert.ok(frames.every(frame => frame.width === 4096));
  const fifth = get(img, 5);
  assert.equal(frames[1].width, 0);
  assert.equal(frames[1].height, 0);
  assert.strictEqual(get(img), frames[0]);
  const exact = { width: 8192, height: 8192 };
  const full = get(exact);
  assert.strictEqual(get(exact), full);
  assert.ok([...frames, fifth].every(frame => frame.width === 0 && frame.height === 0));
});

test('filters | 10,000 distinct sources retain only 64 canvases', () => {
  const get = filteredCache();
  const frames = [];
  for (let i = 0; i < 10000; i++) {
    const img = { width: 32, height: 32 };
    const canvas = get(img);
    assert.strictEqual(get(img), canvas);
    frames.push(canvas);
    if (i >= 64) assert.equal(frames[i - 64].width, 0);
  }
  assert.equal(frames.filter(frame => frame.width && frame.height).length, 64);
});

test('closing a scene releases only its filtered surfaces', () => {
  const get = filteredCache();
  const kept = { width: 1024, height: 1024 };
  const old = { ...kept };
  const a = get(kept), b = get(old), c = get(old, 2);
  get.retain([kept]);
  assert.equal(b.width + c.height, 0);
  assert.equal(a.width, 1024);
  assert.equal(get(kept), a);
  get.retain([]);
  assert.equal(a.width, 0);
});
