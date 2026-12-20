const { test } = require('node:test');
const assert = require('node:assert/strict');
const { filterTargetIds } = require('../src/store/filterTargets.ts');

const layer = (id, extra = {}) => ({ id, type: 'drawing', frames: {}, ...extra });
const layers = [
  layer('a'), layer('b'), layer('c', { locked: true }),
  layer('d', { adjustment: true }), layer('e', { type: 'folder' }), layer('f')
];

test('Ctrl+U targets every selected editable drawing layer', () => {
  assert.deepEqual([...filterTargetIds(layers, 'a', ['a', 'b', 'c', 'd', 'e'])], ['a', 'b']);
});

test('single selection targets only the active layer', () => {
  assert.deepEqual([...filterTargetIds(layers, 'b', ['b'])], ['b']);
});

test('stale selection without the active layer falls back to active only', () => {
  assert.deepEqual([...filterTargetIds(layers, 'f', ['a', 'b'])], ['f']);
});

test('locked active layer with editable selection still targets the rest', () => {
  assert.deepEqual([...filterTargetIds(layers, 'c', ['c', 'a'])], ['a']);
});

test('no editable target yields an empty set', () => {
  assert.equal(filterTargetIds(layers, 'c', ['c', 'd']).size, 0);
});

test('selected folder expands recursively to its contents', () => {
  const tree = [
    layer('root', { type: 'folder' }),
    layer('a', { parentId: 'root' }),
    layer('sub', { type: 'folder', parentId: 'root' }),
    layer('b', { parentId: 'sub' }),
    layer('c', { parentId: 'sub', locked: true }),
    layer('outside')
  ];
  assert.deepEqual([...filterTargetIds(tree, 'root', ['root'])], ['a', 'b']);
});

test('locked folder shields its contents, direct selection still works outside it', () => {
  const tree = [
    layer('root', { type: 'folder', locked: true }),
    layer('a', { parentId: 'root' }),
    layer('outside')
  ];
  assert.deepEqual([...filterTargetIds(tree, 'root', ['root', 'outside'])], ['outside']);
  assert.deepEqual([...filterTargetIds(tree, 'a', ['a'])], []);
});
