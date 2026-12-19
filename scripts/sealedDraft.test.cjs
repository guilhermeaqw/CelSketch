const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SealedDraft } = require('../src/tiles/sealedDraft.ts');

const point = i => {
  const p = { x: i * 1.5, y: Math.sin(i / 7) * 30 };
  if (i % 3) p.pressure = (i % 10) / 10;
  if (i % 4) p.elapsedMs = i * 4;
  return p;
};

test('long stroke releases sealed prefix and materializes the exact points', () => {
  const store = new SealedDraft(256, 64);
  const live = [];
  const original = [];
  let rendered = 0;
  for (let frame = 0; frame < 200; frame++) {
    for (let i = 0; i < 16; i++) {
      const p = point(original.length);
      original.push(p);
      live.push(p);
    }
    rendered = live.length; // painter rasterized everything so far
    const sealed = store.release(live, rendered);
    if (sealed) rendered -= sealed - 1; // anchor stays in the live array
    // Live array never holds the whole gesture once sealing starts.
    assert.ok(live.length <= 256 + 64 + 16, `live tail ${live.length}`);
  }
  assert.equal(original.length, 3200);
  assert.ok(store.sealedCount >= 2560, `sealed ${store.sealedCount}`);
  assert.equal(store.retainedBytes, store.sealedCount * 32);
  assert.deepEqual(store.materialize(live), original);
});

test('mutable tail and unrendered points are never sealed', () => {
  const store = new SealedDraft(64, 32);
  const live = Array.from({ length: 500 }, (_, i) => point(i));
  // Painter only rendered 100: at most one 64 chunk may seal.
  assert.equal(store.release(live, 100), 64);
  assert.equal(live.length, 500 - 63);
  // Everything rendered, but the last 32 stay mutable.
  const before = live.length;
  const sealed = store.release(live, live.length);
  assert.ok(before - (sealed - 1) >= 32);
  assert.deepEqual(store.materialize(live).length, 500);
});

test('short stroke pays nothing and materialize returns the live array', () => {
  const store = new SealedDraft(256, 64);
  const live = Array.from({ length: 100 }, (_, i) => point(i));
  assert.equal(store.release(live, live.length), 0);
  assert.equal(live.length, 100);
  assert.equal(store.materialize(live), live);
  assert.equal(store.retainedBytes, 0);
});

test('anchor keeps the join point and a replaced array is refused', () => {
  const store = new SealedDraft(64, 16);
  const live = Array.from({ length: 300 }, (_, i) => point(i));
  const anchor = live[255];
  assert.equal(store.release(live, live.length), 256);
  assert.equal(live[0], anchor);
  // A different draft (truncated/replaced) must not seal into this store.
  const other = Array.from({ length: 300 }, (_, i) => point(i));
  assert.equal(store.release(other, other.length), 0);
  assert.equal(other.length, 300);
  store.reset();
  assert.equal(store.sealedCount, 0);
  assert.equal(store.materialize(other), other);
});

test('absent pressure and elapsedMs round-trip as absent', () => {
  const store = new SealedDraft(8, 0);
  const live = Array.from({ length: 40 }, (_, i) => point(i));
  const original = live.slice();
  assert.ok(store.release(live, live.length) > 0);
  const restored = store.materialize(live);
  assert.deepEqual(restored, original);
  assert.equal('pressure' in restored[0], false);
  assert.equal('elapsedMs' in restored[0], false);
});
