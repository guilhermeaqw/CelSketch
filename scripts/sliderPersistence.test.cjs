const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { harness } = require('./deferredHarness.cjs');

// Slider de nó/curva: cada tick atualiza o estado na hora (preview vivo),
// mas a escrita no localStorage coalesce via rememberSoon. O módulo real
// roda no harness com relógio/idle falsos; zustand e Harmony são mocks
// mínimos porque só preference/remember importam aqui.
function loadIllustration() {
  const h = harness();
  const writes = [];
  const listeners = {};
  h.sandbox.localStorage = {
    getItem: () => null,
    setItem: (key, value) => writes.push([key, value])
  };
  h.sandbox.addEventListener = (name, fn) => { listeners[name] = fn; };
  const create = fn => {
    const state = fn(() => {}, () => state);
    const store = () => state;
    store.getState = () => state;
    return store;
  };
  const mod = h.load('../src/store/illustration.ts', {
    zustand: { create },
    './useHarmonyStore': {
      useHarmonyStore: {
        getState: () => ({ rightTab: 'colour', notesPanelOpen: false }),
        setState() {},
        subscribe() {}
      }
    }
  });
  return { h, writes, listeners, ...mod };
}

test('burst of slider ticks writes once, with the latest value', () => {
  const { h, writes, rememberSoon } = loadIllustration();
  let value = 0;
  for (let tick = 0; tick < 60; tick++) {
    value = tick;
    rememberSoon('brushGraph.v1', () => ({ percent: value }));
    h.advance(8); // ~120 ticks/s, faster than the refresh rate
  }
  assert.equal(writes.length, 0, 'nothing written during the drag');
  h.advance(250);
  assert.equal(writes.length, 0, 'quiet ended but idle has not run yet');
  h.idle();
  assert.deepEqual(writes, [['studio.brushGraph.v1', '{"percent":59}']]);
});

test('continuous drag is capped by maxWait instead of deferring forever', () => {
  const { h, writes, rememberSoon } = loadIllustration();
  let value = 0;
  for (let tick = 0; tick < 40; tick++) {
    value = tick;
    rememberSoon('brushGraph.v1', () => value);
    h.advance(50);
    h.idle(10, true);
  }
  assert.ok(writes.length >= 1, 'cap forced a write during the long drag');
  assert.ok(writes.length <= 3, `writes stay rare, got ${writes.length}`);
  h.advance(250);
  h.idle();
  assert.equal(writes.at(-1)[1], '39', 'final value is the last tick');
});

test('immediate remember cancels a pending deferred write for the key', () => {
  const { h, writes, remember, rememberSoon } = loadIllustration();
  rememberSoon('pressure.v1', () => ({ stale: true }));
  remember('pressure.v1', {}); // e.g. curve reset
  h.advance(2000);
  h.idle();
  assert.deepEqual(writes, [['studio.pressure.v1', '{}']]);
});

test('pagehide flushes the latest value synchronously', () => {
  const { writes, listeners, rememberSoon } = loadIllustration();
  let value = 1;
  rememberSoon('brushGraph.v1', () => value);
  value = 2;
  rememberSoon('brushGraph.v1', () => value);
  assert.equal(typeof listeners.pagehide, 'function');
  listeners.pagehide();
  assert.deepEqual(writes, [['studio.brushGraph.v1', '2']]);
});

test('node/curve saves go through rememberSoon, preview redraws via rAF', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const curves = read('src/store/pressureCurves.ts');
  assert.match(curves, /rememberSoon\(graphKey,\(\)=>graphs\.getState\(\)\)/);
  assert.match(curves, /rememberSoon\(key,\(\)=>useCurves\.getState\(\)\)/);
  assert.doesNotMatch(curves, /remember\(graphKey/);
  const gallery = read('src/components/rightpanel/BrushGalleryTab.tsx');
  assert.match(gallery, /return scheduleSample\(!!listPreview,/);
  const queue = read('src/components/rightpanel/sampleQueue.ts');
  assert.match(queue, /requestAnimationFrame\(job\)/);
  assert.match(queue, /cancelAnimationFrame\(id\)/);
});
