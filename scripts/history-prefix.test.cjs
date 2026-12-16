const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appendHistoryStrokes, pushHistory } = require('../src/store/historyBudget.ts');

const snapshot = strokes => ({ layers: [{ frames: { 1: strokes } }] });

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
    const points = new Array(500000);
    points[0] = { x: 1, y: 2 };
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
