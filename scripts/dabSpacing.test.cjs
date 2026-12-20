const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');

const hook = registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const {
  DAB_SPACING_FACTOR, baseDabSpacing, compensateDabAlpha, dabSpacingFactor,
  dabSpacingFor, quantizePressure, createLiveDabState, stepDabsIncremental,
  STROKE_DAB_BUDGET, dabBudgetSpacingMultiplier
} = require('../src/utils/dabSpacing.ts');
hook.deregister();

function countDabs(spacing, length = 1000) {
  let count = 0;
  stepDabsIncremental(
    [{ x: 0, y: 0, pressure: 1 }, { x: length, y: 0, pressure: 1 }],
    spacing, createLiveDabState(), () => { count++; }
  );
  return count;
}

const spacedPresets = Object.keys(DAB_SPACING_FACTOR)
  .filter(preset => DAB_SPACING_FACTOR[preset] >= 1.35);

test('spaced presets emit 25-40% fewer dabs per 1000px', () => {
  assert.ok(spacedPresets.length >= 7);
  for (const preset of spacedPresets) {
    for (const size of [8, 24, 60]) {
      const before = countDabs(baseDabSpacing(preset, size, 1));
      const after = countDabs(dabSpacingFor(preset, size, 1));
      const reduction = 1 - after / before;
      assert.ok(reduction >= 0.25 && reduction <= 0.40,
        `${preset} size ${size}: ${before} -> ${after} (${(reduction * 100).toFixed(1)}%)`);
    }
  }
});

test('documented exceptions: binary never spaces, trama barely spaces', () => {
  assert.equal(dabSpacingFactor('sai_binary'), 1);
  assert.equal(dabSpacingFor('sai_binary', 2, 1), baseDabSpacing('sai_binary', 2, 1));
  assert.equal(dabSpacingFactor('node_trama'), 1.15);
  assert.equal(dabSpacingFactor('unknown-preset'), 1.4);
});

test('alpha compensation keeps ink density within 2%', () => {
  // Coverage of N overlapping dabs is 1-(1-a)^N; spacing by f divides N by
  // f, so the compensated alpha must restore the same coverage.
  for (const alpha of [0.01, 0.05, 0.085, 0.13, 0.32, 0.5, 0.85]) {
    for (const factor of [1.35, 1.4]) {
      const before = 1 - Math.pow(1 - alpha, 4);
      const after = 1 - Math.pow(1 - compensateDabAlpha(alpha, factor), 4 / factor);
      assert.ok(Math.abs(after - before) / before < 0.02,
        `alpha ${alpha} factor ${factor}: ${before} vs ${after}`);
    }
  }
  // Discrete dab counts over 1000px with a faint dab (airbrush-like).
  for (const preset of spacedPresets) {
    const size = 24;
    const alpha = 0.01;
    const before = 1 - Math.pow(1 - alpha, countDabs(baseDabSpacing(preset, size, 1)));
    const after = 1 - Math.pow(
      1 - compensateDabAlpha(alpha, dabSpacingFactor(preset)),
      countDabs(dabSpacingFor(preset, size, 1))
    );
    assert.ok(Math.abs(after - before) / before < 0.02,
      `${preset}: coverage ${before.toFixed(4)} -> ${after.toFixed(4)}`);
  }
  assert.equal(compensateDabAlpha(0, 1.4), 0);
  assert.equal(compensateDabAlpha(1, 1.4), 1);
  assert.equal(compensateDabAlpha(0.32, 1), 0.32);
});

test('pressure quantization is monotonic with at most 1/128 error', () => {
  let previous = -1;
  for (let i = 0; i <= 1000; i++) {
    const p = i / 1000;
    const q = quantizePressure(p);
    assert.ok(q >= previous);
    assert.ok(Math.abs(q - p) <= 1 / 128 + 1e-9);
    previous = q;
  }
  assert.equal(quantizePressure(0), 0);
  assert.equal(quantizePressure(1), 1);
  assert.equal(quantizePressure(2), 1);
});

function zigzag(segments, width = 4000) {
  const pts = [{ x: 0, y: 0, pressure: 1 }];
  for (let i = 1; i <= segments; i++) pts.push({ x: i % 2 ? width : 0, y: i, pressure: 1 });
  return pts;
}

test('dab budget multiplier: 1 under budget, doubles per budget tier', () => {
  assert.equal(dabBudgetSpacingMultiplier(0), 1);
  assert.equal(dabBudgetSpacingMultiplier(STROKE_DAB_BUDGET - 1), 1);
  assert.equal(dabBudgetSpacingMultiplier(STROKE_DAB_BUDGET), 2);
  assert.equal(dabBudgetSpacingMultiplier(STROKE_DAB_BUDGET * 2 - 1), 2);
  assert.equal(dabBudgetSpacingMultiplier(STROKE_DAB_BUDGET * 2), 4);
  assert.equal(dabBudgetSpacingMultiplier(STROKE_DAB_BUDGET * 100), 2 ** 20);
  assert.equal(dabBudgetSpacingMultiplier(NaN), 1);
});

test('normal strokes are untouched by the dab budget', () => {
  assert.equal(countDabs(1), 1001);
  assert.equal(countDabs(2.5), 401);
});

test('monster stroke total dabs grow logarithmically, not with length', () => {
  // 500 segments x 4000px at spacing 1 would be ~2M dabs without a budget.
  let count = 0;
  let last = null;
  stepDabsIncremental(zigzag(500), 1, createLiveDabState(), dab => { count++; last = dab; }, true);
  assert.ok(count > STROKE_DAB_BUDGET, `still paints past the budget: ${count}`);
  assert.ok(count < 600000, `bounded well under the naive 2M: ${count}`);
  // Endpoint coverage is preserved on finalize (within the carry threshold).
  assert.ok(Math.hypot(last.x - 0, last.y - 500) < 1, `last dab at ${last.x},${last.y}`);
});

test('chunked live feeding and one-shot replay emit the identical dab sequence', () => {
  const pts = zigzag(60); // 240k px: crosses the budget mid-stroke
  const checksum = feed => {
    let hash = 0;
    let count = 0;
    feed(dab => {
      count++;
      hash = (Math.imul(hash, 31) + Math.round(dab.x * 1024) + Math.round(dab.y * 1024) * 7 + dab.index) | 0;
    });
    return { hash, count };
  };
  const oneShot = checksum(emit =>
    stepDabsIncremental(pts, 1, createLiveDabState(), emit, true));
  const chunked = checksum(emit => {
    const state = createLiveDabState();
    for (let end = 5; end < pts.length; end += 5) {
      stepDabsIncremental(pts.slice(0, end), 1, state, emit);
    }
    stepDabsIncremental(pts, 1, state, emit, true);
  });
  assert.ok(oneShot.count > STROKE_DAB_BUDGET);
  assert.deepEqual(chunked, oneShot);
});

test('extreme jumps past the budget shrink the per-segment cap too', () => {
  const state = createLiveDabState();
  state.started = true;
  state.dabIndex = STROKE_DAB_BUDGET * 10; // multiplier 1024
  const emitted = [];
  stepDabsIncremental(
    [{ x: 0, y: 0, pressure: 1 }, { x: 1e9, y: 0, pressure: 1 }],
    1, state, dab => emitted.push(dab)
  );
  assert.ok(emitted.length <= Math.ceil(18000 / 1024), `got ${emitted.length}`);
  assert.equal(emitted[emitted.length - 1].x, 1e9);
});
