const { test } = require('node:test');
const assert = require('node:assert/strict');
const { supportsLayer, strokeBounds } = require('../src/tiles/eligibility.ts');

const layer = { type: 'drawing', blendMode: 'source-over' };
const pen = {
  tool: 'brush', preset: 'sai_pen', size: 8,
  points: [{ x: 255.5, y: -2.25, pressure: 0 }, { x: 247, y: 8, pressure: 1 }]
};

test('layer checks do not read frames and accept neutral defaults', () => {
  assert.equal(supportsLayer({
    ...layer, keyframes: {}, effects: { blur: 0, glow: 0, dropShadow: false, curveMid: 128 },
    get frames() { throw Error('frames accessed'); }
  }), true);
  assert.equal(supportsLayer({ type: 'drawing' }), true);
});

test('dependent layers and active effects fall back', () => {
  for (const patch of [
    { type: 'folder' }, { type: 'camera' }, { type: 'peg' }, { adjustment: true },
    { parentId: 'group' }, { solo: true }, { maskLayerId: 'mask' }, { clippingMask: true },
    { alphaLock: true }, { keyframes: { 1: {} } }, { blendMode: 'multiply' }
  ]) assert.equal(supportsLayer({ ...layer, ...patch }), false);
  for (const effects of [
    { blur: 2 }, { glow: 1 }, { dropShadow: true }, { curveMid: 90 }, { curvePoints: [[0, 1]] }
  ]) assert.equal(supportsLayer({ ...layer, effects }), false);
});

test('line pens and bare eraser cover fractional tile edges and negative coordinates', () => {
  for (const stroke of [pen, { ...pen, preset: 'fio_ink' }, { ...pen, preset: 'node_kuro' }, { ...pen, tool: 'eraser', preset: undefined }]) {
    assert.deepEqual(strokeBounds(stroke), { x: 242, y: -8, width: 19, height: 21 });
  }
  assert.deepEqual(strokeBounds({ ...pen, size: 0.1, points: [{ x: 0, y: 0 }] }),
    { x: -2, y: -2, width: 4, height: 4 });
});

test('unsupported tools, stamps and selections fall back', () => {
  for (const patch of [
    { tool: 'pencil' }, { tool: 'image' }, { preset: undefined }, { preset: 'sai_marker' },
    { tool: 'eraser' }, { pressureMapping: { stamp: { frames: [] } } },
    { mirroredStampWidth: 12 }, { clipPolys: [pen.points] }, { clipInverted: true },
    { extraPolys: [pen.points] }, { alphaLock: true }
  ]) assert.equal(strokeBounds({ ...pen, ...patch }), null);
});

test('reject empty geometry, numeric overflow and invalid samples anywhere', () => {
  assert.equal(strokeBounds({ ...pen, points: [] }), null);
  for (const size of [0, -1, NaN, Infinity, Number.MAX_VALUE]) {
    assert.equal(strokeBounds({ ...pen, size }), null);
  }
  for (const patch of [
    { x: NaN }, { y: Infinity }, { x: Number.MAX_VALUE }, { elapsedMs: NaN },
    { pressure: -0.1 }, { pressure: 1.01 }, { pressure: NaN }, { pressure: Infinity }
  ]) {
    const points = [...pen.points, { ...pen.points[0], ...patch }];
    assert.equal(strokeBounds({ ...pen, points }), null);
  }
});
