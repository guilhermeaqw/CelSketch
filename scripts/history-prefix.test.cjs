const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appendHistoryStrokes, isDirectStrokeAppend, pushHistory } = require('../src/store/historyBudget.ts');

const snapshot = strokes => ({ layers: [{ frames: { 1: strokes } }] });

test('redo accounting reuses the batch cost without reading appended strokes', () => {
  let reads = 0;
  const base = [{ id: 'first', points: [] }];
  // Observe indexed reads of the actual concatenation without changing its identity.
  base.concat = added => new Proxy(Array.prototype.concat.call(base, added), {
    get(target, key) {
      if (/^\d+$/.test(String(key)) && Number(key) >= base.length) reads++;
      return target[key];
    }
  });
  const batch = Array.from({ length: 4096 }, (_, id) => ({ id, points: [] }));
  const extended = appendHistoryStrokes(base, batch);
  const redo = pushHistory([], snapshot(extended));
  reads = 0;
  assert.equal(pushHistory(redo, snapshot(base)).length, 2);
  assert.equal(reads, 0);
});

test('empty batches keep exact prefix identity without matching sibling branches', () => {
  const base = Object.freeze([{ id: 'a', points: [] }]);
  const empty = appendHistoryStrokes(base, []);
  const sibling = appendHistoryStrokes(base, [{ id: 'b', points: [] }]);
  assert.equal(isDirectStrokeAppend(base, empty), true);
  assert.equal(isDirectStrokeAppend(empty, sibling), false);
  assert.equal(isDirectStrokeAppend(base.slice(), empty), false);
  assert.equal(pushHistory([snapshot(empty)], snapshot(base)).length, 2);
});

test('successive undo steps build redo without walking shared stroke prefixes', () => {
  let reads = 0;
  const base = new Proxy(Array.from({ length: 32 }, (_, id) => ({ id, points: [] })), {
    get(target, key) {
      if (/^\d+$/.test(String(key))) reads++;
      return target[key];
    }
  });
  const extended = appendHistoryStrokes(base, [{ id: 32, points: [] }]);
  const redo = pushHistory([], snapshot(extended));
  reads = 0;
  const next = pushHistory(redo, snapshot(base));
  assert.equal(next.length, 2);
  assert.ok(reads <= 1, `Expected at most the point-array probe, got ${reads} reads`);
});

test('reverse append charges every added stroke and matches ordinary redo eviction', () => {
  // Sparse samples exercise the point estimate without allocating a large drawing.
  function stroke(id) {
    // One additional stroke fits, two exceed 128 MiB even without the base.
    const points = [{ x: 1, y: 2 }];
    points[700000] = { x: 2, y: 3 };
    return { id, points };
  }
  const base = [stroke('base')];
  const added = [stroke('one'), stroke('two')];
  for (const count of [1, 2]) {
    const batch = added.slice(0, count);
    const depth = strokes => pushHistory([snapshot(strokes)], snapshot(base)).length;
    const expected = depth(base.concat(batch));
    assert.equal(expected, count === 1 ? 2 : 1);
    assert.equal(depth(appendHistoryStrokes(base, batch)), expected);
  }
});
