const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');

const imports = new Set(['./brushColor', './brushTips', './variableRibbon']);
const hooks = registerHooks({
  resolve(name, context, next) {
    return next(imports.has(name) ? name + '.ts' : name, context);
  }
});
const { resampleByDistance } = require('../src/utils/brushGeometry.ts');
hooks.deregister();

test('long diagonal retains exact positions, pressure, timing and centered angles', t => {
  const points = Array.from({ length: 1025 }, (_, i) => ({
    x: i * 3, y: i * 4, pressure: i / 1024, elapsedMs: i * 2
  }));
  const hypot = t.mock.method(Math, 'hypot', Math.hypot);
  const result = resampleByDistance(points, 20);
  const calls = hypot.mock.callCount();
  hypot.mock.restore();
  assert.equal(result.length, 257);
  for (let i = 0; i < result.length; i++) {
    const span = Math.min(256, i + 2) - Math.max(0, i - 2);
    assert.deepEqual(result[i], {
      ...points[i * 4], angle: Math.atan2(span * 16, span * 12), t: i / 256
    });
  }
  // One distance per segment, one endpoint check and one per centered tangent.
  assert.equal(calls, points.length - 1 + 1 + result.length);
});

test('spacing across repeated points keeps missing times and the final endpoint', () => {
  const points = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 },
    { x: 1, y: 3, elapsedMs: 9 }, { x: 1, y: 5, elapsedMs: 12 }];
  const angle = Math.atan2(5, 1);
  assert.deepEqual(resampleByDistance(points, 4), [
    { x: 0, y: 0, angle, t: 0 },
    { x: 1, y: 3, pressure: 1, elapsedMs: 9, angle, t: 4 / 6 },
    { x: 1, y: 5, elapsedMs: 12, angle, t: 1 }
  ]);
});
