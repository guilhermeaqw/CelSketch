const { test } = require('node:test');
const assert = require('node:assert/strict');
const { navigatorStrokeBounds } = require('../src/components/canvas/navigatorBounds.ts');

const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
function box(stroke, matrix = identity, scale = 1) {
  const { left, top, right, bottom } = navigatorStrokeBounds(stroke, matrix, scale);
  return [left, top, right, bottom];
}

test('repeated previews skip committed points and replacement strokes with the same id are measured', () => {
  let reads = 0;
  const points = Array.from({ length: 10000 }, (_, i) => ({
    get x() { reads++; return i; }, y: -i
  }));
  const stroke = Object.freeze({ id: 'ink', size: 2, points });
  assert.deepEqual(box(stroke), [-2, -10001, 10001, 2]);
  assert.equal(reads, points.length);
  for (let i = 0; i < 20; i++) box(stroke, { ...identity });
  assert.deepEqual(box({ ...stroke, points: [{ x: 90, y: -20 }] }), [88, -22, 92, -18]);
  assert.deepEqual(box(stroke), [-2, -10001, 10001, 2]);
  assert.equal(reads, points.length);
});

test('rotated strokes use actual points, with fresh bounds on transform and padding changes', () => {
  const stroke = { size: 3, points: [{ x: -10, y: -10 }, { x: 10, y: 10 }] };
  assert.deepEqual(box(stroke), [-13, -13, 13, 13]);
  const matrix = { a: 1, b: 1, c: -1, d: 1, e: 0, f: 0 };
  const pad = 3 * Math.SQRT2;
  assert.deepEqual(box(stroke, matrix, Math.SQRT2), [-pad, -20-pad, pad, 20+pad]);
  matrix.e = 100;
  assert.deepEqual(box(stroke, matrix, Math.SQRT2), [100-pad, -20-pad, 100+pad, 20+pad]);
  matrix.f = -50;
  assert.deepEqual(box(stroke, matrix, 1), [97, -73, 103, -27]);
  assert.deepEqual(box(stroke, matrix, 2), [94, -76, 106, -24]);
});

test('image endpoint has no brush padding and empty strokes leave the paper unchanged', () => {
  const image = { size: 10, points: [], imageX: 0, imageY: -50, imageW: 300, imageH: 25 };
  assert.deepEqual(box(image), [300, -25, 300, -25]);
  assert.deepEqual(box({ ...image, points: [{ x: 0, y: -50 }] }), [-10, -60, 300, -25]);
  assert.deepEqual(box({ size: 5, points: [] }), [Infinity, Infinity, -Infinity, -Infinity]);
});
