const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BrushTipCache } = require('../src/utils/brushTipCache.ts');
const { getBinaryCircleStamp, getProceduralTip } = require('../src/utils/brushTips.ts');
const gov = require('../src/utils/memoryGovernor.ts');

const MiB = 1024 * 1024;
const canvas = (width, height = width) => ({ width, height });

test('brush tips: byte slice caps the sum of all tip maps, LRU first', t => {
  const a = new BrushTipCache(1000);
  const b = new BrushTipCache(1000);
  t.after(() => { a.dispose(); b.dispose(); });
  // Carimbos de 256x256 = 256 KiB cada; a fatia normal é 16 MiB = 64 deles.
  for (let i = 0; i < 40; i++) a.set('a' + i, canvas(256));
  for (let i = 0; i < 40; i++) b.set('b' + i, canvas(256));
  assert.ok(a.bytes() + b.bytes() <= 16 * MiB, 'sum within slice: ' + (a.bytes() + b.bytes()));
  assert.ok(b.get('b39'), 'newest survives');
  assert.equal(b.get('b0'), undefined, 'oldest of the growing map evicted first');
  assert.ok(a.get('a0'), 'other map untouched while the growing one trims itself');
});

test('brush tips: count cap still applies and get refreshes LRU order', t => {
  const cache = new BrushTipCache(3);
  t.after(() => cache.dispose());
  cache.set('x', canvas(10));
  cache.set('y', canvas(10));
  cache.set('z', canvas(10));
  assert.ok(cache.get('x'));
  cache.set('w', canvas(10));
  assert.equal(cache.get('y'), undefined);
  assert.ok(cache.get('x'));
  assert.equal(cache.size, 3);
  assert.equal(cache.bytes(), 3 * 10 * 10 * 4);
});

test('brush tips: governor sees the bytes and evicts under global pressure', t => {
  const cache = new BrushTipCache(1000);
  t.after(() => cache.dispose());
  for (let i = 0; i < 8; i++) cache.set('p' + i, canvas(256));
  const row = gov.memoryReport().caches.find(c => c.id === 'brushTips');
  assert.ok(row, 'brushTips registered');
  assert.ok(row.bytes >= cache.bytes());
  assert.equal(row.observeOnly, false);

  const pressure = gov.registerGovernedCache({
    id: 'test-brush-pressure', priority: 5, observeOnly: true,
    estimateBytes: () => gov.memoryBudgetBytes()
  });
  try {
    gov.cancelMemoryEnforce();
    const result = gov.enforceMemoryBudget();
    assert.ok(result.evicted.some(e => e.id === 'brushTips'));
    // A ponta mais recente (a do traço atual) nunca sai pelo governador.
    assert.ok(cache.get('p7'));
    assert.equal(cache.size, 1);
  } finally {
    pressure();
  }
});

test('brush tips: procedural and binary stamps still render through the cache', t => {
  const original = global.document;
  t.after(() => {
    if (original === undefined) delete global.document;
    else global.document = original;
  });
  global.document = {
    createElement() {
      const c = { width: 0, height: 0 };
      c.getContext = () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {}, beginPath() {}, arc() {}, fill() {}, ellipse() {},
        set fillStyle(_) {}, set globalAlpha(_) {}
      });
      return c;
    }
  };
  const tip = getProceduralTip('soft', '#ff0000');
  assert.equal(getProceduralTip('soft', '#ff0000'), tip, 'same instance from cache');
  const stamp = getBinaryCircleStamp(32, '#00ff00');
  assert.equal(getBinaryCircleStamp(32, '#00ff00'), stamp);
  assert.equal(stamp.width, 32);
});
