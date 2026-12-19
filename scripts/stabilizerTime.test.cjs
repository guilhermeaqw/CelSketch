const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');

const hook = registerHooks({
  resolve(spec, context, next) {
    if (spec === '../../utils/cameraUtils') {
      return next('data:text/javascript,export const getActiveCameraLayer=null,getInterpolatedCamera=null,cameraViewToArtwork=null', context);
    }
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const {
  appendSamples, stabilizerAlphaRef, timeNormalizedAlpha, STABILIZER_DT_REF_MS
} = require('../src/components/canvas/pointerInput.ts');
hook.deregister();

// Cursor at constant velocity; tip lag in px / velocity = lag in ms.
function lagMs(rateHz, smoothing, timed = true) {
  const dt = 1000 / rateHz;
  const velocity = 1; // px per ms
  const first = { x: 0, y: 0, pressure: 0.5, elapsedMs: timed ? 0 : undefined };
  const points = [first];
  const samples = [];
  let lastT = 0;
  for (let t = dt; t <= 2000; t += dt) {
    lastT = t;
    samples.push({ x: velocity * t, y: 0, pressure: 0.5, elapsedMs: timed ? t : undefined });
  }
  const tip = appendSamples(points, samples, smoothing, first);
  return (velocity * lastT - tip.x) / velocity;
}

test('lag in ms is equivalent at 60/120/200Hz (variation under 15%)', () => {
  // Ramp lag of a sampled EMA equals its time constant only for small alpha
  // (high smoothing, where lag actually matters). The step-response time
  // constant below is preserved exactly at every smoothing.
  for (const smoothing of [70, 90]) {
    const lags = [60, 120, 200].map(rate => lagMs(rate, smoothing));
    const variation = (Math.max(...lags) - Math.min(...lags)) / Math.min(...lags);
    assert.ok(variation < 0.15,
      `smoothing ${smoothing}: lags ${lags.map(l => l.toFixed(1)).join('/')}ms`);
    // 120Hz is the reference rate: its lag matches the historical alpha.
    const alpha = stabilizerAlphaRef(smoothing);
    const expected = STABILIZER_DT_REF_MS * (1 - alpha) / alpha;
    assert.ok(Math.abs(lags[1] - expected) / expected < 0.05,
      `smoothing ${smoothing}: 120Hz lag ${lags[1].toFixed(1)} vs ${expected.toFixed(1)}`);
  }
});

test('step-response time constant is rate-independent at any smoothing', () => {
  for (const smoothing of [35, 50, 90]) {
    const remaining = [60, 120, 200].map(rate => {
      const dt = 1000 / rate;
      const first = { x: 0, y: 0, pressure: 1, elapsedMs: 0 };
      const samples = [];
      const steps = Math.round(50 / dt);
      for (let i = 1; i <= steps; i++) samples.push({ x: 100, y: 0, pressure: 1, elapsedMs: i * dt });
      return 100 - appendSamples([first], samples, smoothing, first).x;
    });
    const variation = (Math.max(...remaining) - Math.min(...remaining)) / Math.max(...remaining);
    assert.ok(variation < 0.02,
      `smoothing ${smoothing}: remaining ${remaining.map(r => r.toFixed(2)).join('/')}`);
  }
});

test('without elapsedMs the historical per-sample behavior is preserved', () => {
  const lags = [60, 200].map(rate => lagMs(rate, 90, false));
  // Legacy: lag scales with sample period, so 60Hz lags far more than 200Hz.
  assert.ok(lags[0] > lags[1] * 2.5, `legacy lags ${lags.map(l => l.toFixed(1)).join('/')}`);
  const first = { x: 0, y: 0, pressure: 1 };
  const points = [first];
  const tip = appendSamples(points, [{ x: 100, y: 0, pressure: 1 }], 90, first);
  assert.equal(tip.x, 100 * stabilizerAlphaRef(90));
});

test('pressure smoothing is also normalized by time', () => {
  const finals = [60, 120, 200].map(rate => {
    const dt = 1000 / rate;
    const first = { x: 0, y: 0, pressure: 0, elapsedMs: 0 };
    const samples = [];
    for (let t = dt; t <= 100; t += dt) samples.push({ x: t, y: 0, pressure: 1, elapsedMs: t });
    return appendSamples([first], samples, 50, first).pressure;
  });
  assert.ok(Math.max(...finals) - Math.min(...finals) < 0.02,
    `pressures ${finals.map(p => p.toFixed(3)).join('/')}`);
});

test('alpha guards: duplicate timestamps and huge dt', () => {
  const alpha = stabilizerAlphaRef(90);
  assert.equal(timeNormalizedAlpha(alpha, undefined), alpha);
  assert.equal(timeNormalizedAlpha(alpha, 0), alpha);
  assert.equal(timeNormalizedAlpha(alpha, -5), alpha);
  assert.equal(timeNormalizedAlpha(alpha, 10000), timeNormalizedAlpha(alpha, 100));
  assert.ok(Math.abs(timeNormalizedAlpha(alpha, STABILIZER_DT_REF_MS) - alpha) < 1e-12);
});
