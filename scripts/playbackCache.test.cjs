const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPlaybackCache } = require('../src/components/canvas/playbackCache.ts');
const { playbackInvalidation } = require('../src/components/canvas/playbackInvalidation.ts');
const gov = require('../src/utils/memoryGovernor.ts');

function fakeDocument(t) {
  const original = global.document;
  t.after(() => {
    if (original === undefined) delete global.document;
    else global.document = original;
  });
  global.document = {
    createElement() {
      return { width: 0, height: 0, getContext: () => ({ drawImage() {} }) };
    }
  };
}

const layer = (id, frames, extra = {}) => ({
  id, type: 'drawing', visible: true, opacity: 1, frames, ...extra
});
const key = layersRef => ({
  layersRef, postProcessRef: null, cameraViewMode: false,
  width: 1280, height: 720, imageTick: 0, lightTable: false, activeLayerId: 'a'
});
const source = { width: 1280, height: 720 };

test('invalidation: edited cel only, honoring hold and exposure', () => {
  const cel = [{}];
  const base = [layer('a', { 1: cel, 5: cel, 9: cel })];
  const edited = [layer('a', { 1: cel, 5: [{}], 9: cel })];
  assert.deepEqual(playbackInvalidation(base, edited), [{ from: 5, to: 6 }]);

  const hold = [layer('a', { 1: cel, 5: cel, 9: cel }, { holdFrames: true })];
  const holdEdited = [layer('a', { 1: cel, 5: [{}], 9: cel }, { holdFrames: true })];
  assert.deepEqual(playbackInvalidation(hold, holdEdited), [{ from: 5, to: 9 }]);

  const exposed = [layer('a', { 5: cel }, { celDurations: { 5: 3 } })];
  const exposedEdited = [layer('a', { 5: [{}] }, { celDurations: { 5: 3 } })];
  assert.deepEqual(playbackInvalidation(exposed, exposedEdited), [{ from: 5, to: 8 }]);
  const shortened = [layer('a', { 5: cel }, { celDurations: { 5: 1 } })];
  assert.deepEqual(playbackInvalidation(exposed, shortened), [{ from: 5, to: 8 }]);

  // Cel removido com hold: frames até o próximo cel voltam ao anterior.
  const removed = [layer('a', { 1: cel, 9: cel }, { holdFrames: true })];
  assert.deepEqual(playbackInvalidation(hold, removed), [{ from: 5, to: 9 }]);
});

test('invalidation: composition changes clear all, cosmetic changes clear none', () => {
  const cel = [{}];
  const base = [layer('a', { 1: cel }), layer('b', { 1: cel })];
  assert.equal(playbackInvalidation(base, [base[0], { ...base[1], opacity: 0.5 }]), 'all');
  assert.equal(playbackInvalidation(base, [base[1], base[0]]), 'all');
  assert.equal(playbackInvalidation(base, [...base, layer('c', {})]), 'all');
  assert.equal(playbackInvalidation(base, [base[0], { ...base[1], visible: false }]), 'all');
  assert.deepEqual(playbackInvalidation(base, [{ ...base[0], name: 'Novo' }, base[1]]), []);
  assert.deepEqual(playbackInvalidation(base, base), []);
});

test('cache: editing one frame keeps the other cached frames', t => {
  fakeDocument(t);
  const cel = [{}];
  const layers = [layer('a', { 1: cel, 2: cel, 3: cel, 4: cel })];
  const cache = createPlaybackCache();
  t.after(() => cache.dispose());
  cache.prepare(key(layers));
  for (let frame = 1; frame <= 4; frame++) cache.capture(frame, source, 1280, 720, 10);
  assert.equal(cache.bytes(), 4 * 1280 * 720 * 4);

  const edited = [layer('a', { 1: cel, 2: [{}], 3: cel, 4: cel })];
  cache.prepare(key(edited));
  assert.deepEqual(cache.cachedFrames().sort(), [1, 3, 4]);
  assert.equal(cache.bytes(), 3 * 1280 * 720 * 4);
  assert.ok(cache.get(1));
  assert.equal(cache.get(2), undefined);

  // Mudança de composição continua limpando tudo.
  cache.prepare({ ...key(edited), width: 640 });
  assert.deepEqual(cache.cachedFrames(), []);
  assert.equal(cache.bytes(), 0);
});

test('cache: LRU eviction and loop longer than capacity keeps its working set', t => {
  fakeDocument(t);
  const cache = createPlaybackCache();
  t.after(() => cache.dispose());
  cache.prepare(key([layer('a', {})]));
  const play = frame => {
    if (cache.get(frame)) return true;
    cache.capture(frame, source, 100, 100, 3);
    return false;
  };
  // Primeiro loop de 4 frames com capacidade 3: 1,2,3 entram, 4 não despeja.
  assert.deepEqual([1, 2, 3, 4].map(play), [false, false, false, false]);
  // Loops seguintes: acerto estável em 3 de 4, nunca zero.
  for (let loop = 0; loop < 5; loop++) {
    assert.deepEqual([1, 2, 3, 4].map(play), [true, true, true, false]);
  }
  assert.deepEqual(cache.cachedFrames().sort(), [1, 2, 3]);

  // Seek para longe: o salto liga a adaptação e a faixa nova entra,
  // despejando a antiga.
  for (let frame = 20; frame <= 22; frame++) assert.equal(play(frame), false);
  assert.deepEqual(cache.cachedFrames().sort((a, b) => a - b), [20, 21, 22]);
});

test('cache: peek serves scrub without destroying the cache on mismatch', t => {
  fakeDocument(t);
  const cel = [{}];
  const layers = [layer('a', { 1: cel, 2: cel })];
  const cache = createPlaybackCache();
  t.after(() => cache.dispose());
  cache.prepare(key(layers));
  cache.capture(1, source, 100, 100, 10);
  cache.capture(2, source, 100, 100, 10);

  // Scrub com light table ligado: miss, mas o cache do play sobrevive.
  assert.equal(cache.peek({ ...key(layers), lightTable: true }, 1), undefined);
  assert.deepEqual(cache.cachedFrames().sort(), [1, 2]);
  // Scrub normal acerta; edição no frame 2 invalida só ele também no scrub.
  assert.ok(cache.peek(key(layers), 1));
  const edited = [layer('a', { 1: cel, 2: [{}] })];
  assert.equal(cache.peek(key(edited), 2), undefined);
  assert.ok(cache.peek(key(edited), 1));
});

test('governor: playback registers bytes and evicts LRU under global pressure', async t => {
  fakeDocument(t);
  const cache = createPlaybackCache();
  t.after(() => cache.dispose());
  cache.prepare(key([layer('a', {})]));
  for (let frame = 1; frame <= 4; frame++) cache.capture(frame, source, 1280, 720, 10);
  const frameBytes = 1280 * 720 * 4;
  const row = gov.memoryReport().caches.find(c => c.id === 'playback');
  assert.ok(row, 'playback registered');
  assert.equal(row.bytes, 4 * frameBytes);
  assert.equal(row.observeOnly, false);

  // Pressão global: cache observado gigante força despejo do playback,
  // mantendo o frame mais recente.
  const pressure = gov.registerGovernedCache({
    id: 'test-playback-pressure', priority: 5, observeOnly: true,
    estimateBytes: () => gov.memoryBudgetBytes()
  });
  t.after(() => pressure());
  gov.cancelMemoryEnforce();
  const result = gov.enforceMemoryBudget();
  assert.ok(result.evicted.some(e => e.id === 'playback'));
  assert.deepEqual(cache.cachedFrames(), [4]);
  assert.equal(cache.bytes(), frameBytes);
});
