const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TileGrid } = require('../src/tiles/grid.ts');

const grid = new TileGrid(10, 9, 4);
const keys = (x, y, width, height) => grid.keys({ x, y, width, height });

test('row-major keys start at zero and omit tiles outside the query', () => {
  assert.equal(grid.count, 9);
  assert.deepEqual(keys(-10, -20, 30, 40), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(keys(5, 2, 8, 6), [1, 2, 4, 5]);
  assert.deepEqual(keys(-1, -1, 5, 5), [0]);
});

test('partial tiles clip to the document and round-trip independently', () => {
  assert.deepEqual(grid.rect(8), { x: 8, y: 8, width: 2, height: 1 });
  for (let key = 0; key < grid.count; key++) {
    assert.deepEqual(grid.keys(grid.rect(key)), [key]);
  }
  const small = new TileGrid(2, 3, 8);
  assert.equal(small.count, 1);
  assert.deepEqual(small.rect(0), { x: 0, y: 0, width: 2, height: 3 });
});

test('half-open edges and subpixel overlap', () => {
  assert.deepEqual(keys(4, 4, 4, 4), [4]);
  assert.deepEqual(keys(3.75, 3.75, 0.25, 0.25), [0]);
  assert.deepEqual(keys(3.75, 3.75, 0.5, 0.5), [0, 1, 3, 4]);
  assert.deepEqual(keys(9.9, 8.9, 1, 1), [8]);
});

test('empty, inverted and touching rectangles have no intersection', () => {
  for (const args of [[1, 1, 0, 2], [2, 1, 3, -1], [-3, 0, 3, 2],
    [0, -2, 8, 2], [10, 1, 2, 3], [1, 9, 1, 1]]) {
    assert.deepEqual(keys(...args), []);
  }
  const empty = new TileGrid(0, 10, 4);
  assert.equal(empty.count, 0);
  assert.deepEqual(empty.keys(grid.rect(0)), []);
});

test('rejects invalid keys and dimensions', () => {
  for (const key of [-1, 0.5, 9, NaN]) assert.throws(() => grid.rect(key), RangeError);
  for (const args of [[1, 1, 0], [1, -1, 2], [1, 1, 1.5], [Infinity, 2, 4]]) {
    assert.throws(() => new TileGrid(...args), RangeError);
  }
});
