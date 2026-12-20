const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LiveComposition } = require('../src/components/canvas/liveComposition.ts');
const gov = require('../src/utils/memoryGovernor.ts');

function stage(t, count = 10, size = 64) {
  const original = global.document;
  t.after(() => {
    if (original === undefined) delete global.document;
    else global.document = original;
  });
  function context() {
    const canvas = { width: size, height: size, ids: [], addEventListener() {} };
    return {
      canvas, isContextLost: () => false, save() {}, restore() {}, resetTransform() {},
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      clearRect() { canvas.ids = []; },
      drawImage(source) { canvas.ids.push(...source.ids); }
    };
  }
  global.document = {
    createElement() {
      const ctx = context();
      ctx.canvas.getContext = () => ctx;
      return ctx.canvas;
    }
  };
  const composition = new LiveComposition();
  t.after(() => composition.dispose());
  const target = context();
  const layers = Array.from({ length: count }, (_, id) => ({ id: String(id), type: 'drawing' }));
  function draw(index) {
    target.canvas.ids = [];
    composition.draw(target, layers, layers[index].id, true, false, [1], (ctx, start, end) => {
      for (let i = start; i < end; i++) ctx.canvas.ids.push(layers[i].id);
    }, false, target.canvas);
    assert.deepEqual(target.canvas.ids, layers.map(l => l.id));
  }
  return { composition, draw, layers };
}

test('bands: retained surfaces register in the governor report', t => {
  const { composition, draw } = stage(t);
  draw(5);
  const bandBytes = 64 * 64 * 4;
  assert.equal(composition.bytes(), 2 * bandBytes, 'lower and upper band retained');
  const row = gov.memoryReport().caches.find(c => c.id === 'bands');
  assert.ok(row, 'bands registered');
  assert.equal(row.bytes, 2 * bandBytes);
  assert.equal(row.observeOnly, false);
});

test('bands: governor eviction frees surfaces and the next draw repaints exactly', t => {
  const { composition, draw } = stage(t);
  draw(5);
  const bandBytes = 64 * 64 * 4;
  // Despejo parcial: uma banda sai, a outra fica.
  assert.equal(composition.evict(bandBytes), bandBytes);
  assert.equal(composition.bytes(), bandBytes);
  draw(5);
  assert.equal(composition.bytes(), 2 * bandBytes, 'evicted band repainted on demand');

  const pressure = gov.registerGovernedCache({
    id: 'test-bands-pressure', priority: 5, observeOnly: true,
    estimateBytes: () => gov.memoryBudgetBytes()
  });
  t.after(() => pressure());
  gov.cancelMemoryEnforce();
  const result = gov.enforceMemoryBudget();
  assert.ok(result.evicted.some(e => e.id === 'bands'));
  assert.equal(composition.bytes(), 0);
  draw(5);
  assert.equal(composition.bytes(), 2 * bandBytes);
});

test('bands: dispose removes the instance from the governor', t => {
  const { composition, draw } = stage(t);
  draw(5);
  composition.dispose();
  const row = gov.memoryReport().caches.find(c => c.id === 'bands');
  assert.equal(row.bytes, 0);
});
