const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGraphics, resolveGraphics } = require('../src/utils/graphicsProfiles.ts');

const custom = { scale: 1.5, layerCache: false, playbackCache: true, studyDetail: false, filters: 'cpu' };

test('manual profiles use their own scale, caches, detail and filters', () => {
  for (const [mode, scale, enabled, filters] of [
    ['eco', 1, false, 'auto'], ['high', 1.5, true, 'hybrid'], ['ultra', 2, true, 'gpu']
  ]) {
    assert.deepEqual(resolveGraphics(mode, custom), {
      scale, layerCache: enabled, playbackCache: enabled, studyDetail: enabled, filters
    });
  }
});

test('serialized custom settings survive switching profiles and reloading', () => {
  for (const scale of [1, 1.5, 2]) {
    for (const filters of ['auto', 'cpu', 'gpu', 'hybrid']) {
      const settings = { ...custom, scale, filters };
      for (const mode of ['auto', 'eco', 'high', 'ultra', 'custom']) {
        const saved = JSON.parse(JSON.stringify({ performanceMode: mode, customGraphics: settings }));
        const restored = loadGraphics(saved.performanceMode, saved.customGraphics, 'cpu');
        assert.deepEqual(restored, saved);
        assert.deepEqual(resolveGraphics('custom', restored.customGraphics), settings);
      }
    }
  }
});

test('reject invalid scales, incomplete flags, unknown filters and modes', () => {
  for (const patch of [
    ...[0, 0.99, 1.25, 2.01, NaN, Infinity, '2', null].map(scale => ({ scale })),
    { layerCache: 1 }, { playbackCache: 'false' }, { studyDetail: undefined }, { filters: 'invalid' }
  ]) {
    assert.equal(loadGraphics('custom', { ...custom, ...patch }, 'auto').customGraphics, null);
  }
  for (const mode of ['invalid', null, undefined, 1, '__proto__']) {
    assert.deepEqual(loadGraphics(mode, null, 'auto'), { performanceMode: 'auto', customGraphics: null });
  }
});

// Each import models a new app session with its own cached hardware recommendation.
let session = 0;
function replaceGlobal(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original);
    else delete globalThis[key];
  });
}

test('legacy filter migrates when no profile was saved', async t => {
  const storage = new Map();
  replaceGlobal(t, 'localStorage', {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value)
  });
  const prefs = await import('../src/utils/graphicsPreference.ts?first');
  prefs.setGraphicsPreference('cpu');
  const reloaded = await import('../src/utils/graphicsPreference.ts?restart');
  const migrated = loadGraphics(undefined, undefined, reloaded.getGraphicsPreference());
  assert.equal(migrated.performanceMode, 'custom');
  assert.equal(migrated.customGraphics.filters, 'cpu');
});

test('explicit preset survives restart when the old filter key still exists', () => {
  const saved = { performanceMode: 'eco', customGraphics: null };
  assert.deepEqual(loadGraphics(saved.performanceMode, saved.customGraphics, 'gpu'), saved);
});

for (const [name, cores, memory, ratio, renderer, expected, probes] of [
  ['four cores', 4, 8, 2, 'GPU', 'eco', 0],
  ['four GB', 8, 4, 2, 'GPU', 'eco', 0],
  ['unknown cores', undefined, 8, 2, 'GPU', 'eco', 0],
  ['unknown memory', 5, undefined, 2, 'GPU', 'high', 1],
  ['seven cores', 7, 8, 2, 'GPU', 'high', 1],
  ['DPR boundary', 8, 8, 1.5, 'GPU', 'high', 1],
  ['above DPR boundary', 8, 8, 1.51, 'GPU', 'ultra', 1],
  ['no WebGL2', 8, 8, 2, null, 'eco', 1],
  ['probe error', 8, 8, 2, 'throw', 'eco', 1],
  ...['ANGLE (Intel, Intel(R) UHD Graphics 620)', 'Intel Iris Xe Graphics', 'AMD Radeon(TM) Graphics', 'AMD Radeon 780M']
    .map(device => [device, 8, 8, 2, device, 'high', 1]),
  ['dedicated Arc', 8, 8, 2, 'Intel Arc A750', 'ultra', 1],
  ...['WARP','softpipe','swrast','SwiftShader', 'Microsoft Basic Render Driver', 'LLVMpipe', 'Software', 'virgl']
    .map(device => [device, 8, 8, 2, device, 'eco', 1])
]) {
  test('hardware detection: ' + name, async t => {
    const requests = [];
    let released = 0;
    replaceGlobal(t, 'navigator', { hardwareConcurrency: cores, deviceMemory: memory });
    replaceGlobal(t, 'window', { devicePixelRatio: ratio });
    replaceGlobal(t, 'document', {
      createElement: tag => ({
        getContext(type, options) {
          requests.push([tag, type, options]);
          if (renderer === 'throw') throw new Error('WebGL unavailable');
          if (!renderer) return null;
          return {
            getExtension(key) {
              if (key === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 1 };
              if (key === 'WEBGL_lose_context') return { loseContext() { released++; } };
              return null;
            },
            getParameter: key => key === 1 ? renderer : null
          };
        }
      })
    });
    const api = await import('../src/utils/graphicsProfiles.ts?session=' + ++session);
    const settings = { ...api.resolveGraphics(expected), filters: 'auto' };
    assert.deepEqual(api.resolveGraphics('auto'), settings);
    assert.deepEqual(api.resolveGraphics('custom', null), settings);
    assert.deepEqual(requests, probes ? [['canvas', 'webgl2', { failIfMajorPerformanceCaveat: true }]] : []);
    assert.equal(released, renderer && renderer !== 'throw' ? probes : 0);
  });
}
