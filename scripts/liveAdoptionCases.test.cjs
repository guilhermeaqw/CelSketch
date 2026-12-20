const { test } = require('node:test');
const assert = require('node:assert/strict');
const { liveDabPoints, hasStartHook } = require('../src/utils/liveHoldback.ts');
const { adoptionOffer } = require('../src/utils/adoptionTarget.ts');
const { canRenderLiveIncremental, isDabPreset } = require('../src/utils/dabEligibility.ts');

const pts = list => list.map(([x, y]) => ({ x, y, pressure: 1 }));

test('holdback keeps the liftoff hook point unstamped until finalize', () => {
  const stroke = pts([[0, 0], [40, 0], [80, 0], [120, 0], [118, 1]]);
  assert.deepEqual(liveDabPoints(stroke), stroke.slice(0, 4));
  // A forward short last segment is held too, then stamped by finalize.
  const forward = pts([[0, 0], [40, 0], [80, 0], [120, 0], [122, 0]]);
  assert.deepEqual(liveDabPoints(forward), forward.slice(0, 4));
  // Long last segment stamps immediately: it can never be trimmed.
  const long = pts([[0, 0], [40, 0], [80, 0], [120, 0]]);
  assert.equal(liveDabPoints(long), long);
});

test('holdback mirrors the touchdown hook rules', () => {
  const hook = pts([[10, 10], [8, 10], [60, 10], [110, 10], [160, 10]]);
  assert.equal(hasStartHook(hook), true);
  assert.deepEqual(liveDabPoints(hook), hook.slice(1));
  // Too short for the committed start cut to be certain: stamp nothing yet.
  assert.deepEqual(liveDabPoints(hook.slice(0, 4)), []);
  assert.deepEqual(liveDabPoints(hook.slice(0, 3)), []);
  // First segment under 3px might still become a hook.
  assert.deepEqual(liveDabPoints(pts([[10, 10], [12, 10]])), []);
  // First segment of 3px or more can never be a hook.
  const safe = pts([[10, 10], [30, 10]]);
  assert.equal(liveDabPoints(safe), safe);
  const safe3 = pts([[10, 10], [12, 10], [60, 10]]);
  assert.equal(hasStartHook(safe3), false);
  assert.equal(liveDabPoints(safe3), safe3);
});

test('held cel offers the commit target key only when commit materializes', () => {
  const base = { layerId: 'ink', currentFrame: 5, celSourceFrame: 2, baseKey: 'ink:2:base', baseCount: 7 };
  assert.deepEqual(adoptionOffer({ ...base, tool: 'eraser' }),
    { key: 'ink:5:base', adoptableTarget: true });
  assert.deepEqual(adoptionOffer({ ...base, tool: 'brush', holdFrames: true }),
    { key: 'ink:5:base', adoptableTarget: true });
  assert.deepEqual(adoptionOffer({ ...base, tool: 'brush', alphaLock: true }),
    { key: 'ink:5:base', adoptableTarget: true });
  // Plain brush on a stretched cel commits only the new stroke: the live
  // buffer (base + draft) must never adopt.
  assert.deepEqual(adoptionOffer({ ...base, tool: 'brush' }),
    { key: 'ink:2:base', adoptableTarget: false });
  // Empty base and direct cel adopt under the target key.
  assert.deepEqual(adoptionOffer({ ...base, tool: 'brush', baseCount: 0, celSourceFrame: 0, baseKey: 'ink:0:base' }),
    { key: 'ink:5:base', adoptableTarget: true });
  assert.deepEqual(adoptionOffer({ ...base, tool: 'brush', celSourceFrame: 5, baseKey: 'ink:5:base' }),
    { key: 'ink:5:base', adoptableTarget: true });
});

test('dab eraser eligibility requires the creation flag', () => {
  const eraser = preset => ({ tool: 'eraser', preset, points: [] });
  assert.equal(isDabPreset('sai_airbrush'), true);
  assert.equal(isDabPreset('sai_pen'), false);
  for (const preset of ['sai_airbrush', 'csp_line', 'sai_binary']) {
    assert.equal(canRenderLiveIncremental(eraser(preset)), false, preset + ' legacy');
    assert.equal(canRenderLiveIncremental({ ...eraser(preset), dabErase: true }), true, preset);
  }
  assert.equal(canRenderLiveIncremental({ ...eraser('sai_pen'), dabErase: true }), false);
  assert.equal(canRenderLiveIncremental({ tool: 'brush', preset: 'sai_airbrush', points: [] }), true);
  assert.equal(canRenderLiveIncremental({
    tool: 'eraser', preset: 'sai_airbrush', dabErase: true, points: [],
    pressureMapping: { stamp: { frames: [] }, size: [0, 1], opacity: [0, 1] }
  }), false);
});

test('held tablet tip reuses its prefix without changing the original samples', () => {
  const raw = pts([[0, 0], [8, 0], [16, 0], [17, 0]]);
  const session = {};
  const kept = liveDabPoints(raw, session);
  for (let x = 18; x < 2018; x++) {
    raw.push({ x, y: 0, pressure: 1 });
    assert.equal(liveDabPoints(raw, session), kept);
    assert.equal(kept.length, raw.length - 1);
  }
  assert.deepEqual(kept, raw.slice(0, -1));
  assert.notEqual(liveDabPoints(raw, {}), kept);
});
