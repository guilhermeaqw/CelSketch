const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createIdleStabilizer } = require('../src/components/stage/idleStabilizer.ts');
const { createLivePaint } = require('../src/components/canvas/livePaint.ts');
const { resolvePressure } = require('../src/components/canvas/penPressure.ts');

function session(pointerType = 'pen', tool = 'brush') {
  const pressure = resolvePressure({ pointerType, pressure: pointerType === 'pen' ? .7 : .5 }, true);
  const tip = { x: 3, y: 2, pressure: .4, elapsedMs: 10 };
  return {
    isDrawing: true,
    draftStrokeRef: { current: { id: 'a', tool, smoothing: 95, points: [tip] } },
    stabilizerCursorRef: { current: { x: 103, y: 52, pressure, elapsedMs: 10 } },
    stabilizerTipRef: { current: tip },
    timedStart: { current: 0 },
    shiftLineAxisRef: { current: null }
  };
}

for (const pointer of ['mouse', 'pen']) {
  test(pointer + ' reaches the stationary target without more input and stops painting', () => {
    for (const tool of ['brush', 'pencil', 'eraser']) {
      const s = session(pointer, tool);
      const advance = createIdleStabilizer();
      let now = 10, pending;
      const paint = createLivePaint({
        requestAnimationFrame(fn) { pending = fn; return 0; },
        cancelAnimationFrame() { pending = null; }
      });
      paint.drawStageRef.current = () => {
        if (advance(s, 95, 2, now)) paint.scheduleLivePaint();
      };
      paint.scheduleLivePaint();
      while (pending && now < 700) {
        const frame = pending;
        pending = null;
        frame();
        now += 16;
      }
      assert.equal(pending, null);
      const points = s.draftStrokeRef.current.points;
      assert.ok(points.length > 2);
      for (let i = 1; i < points.length; i++) {
        assert.ok(points[i].x > points[i-1].x);
        assert.ok(points[i].elapsedMs > points[i-1].elapsedMs);
      }
      const end = points.at(-1);
      assert.equal(end, s.stabilizerTipRef.current);
      assert.deepEqual(end, { x: 103, y: 52, pressure: pointer === 'pen' ? .7 : 1, elapsedMs: now - 16 });
      assert.equal(advance(s, 95, 2, now), false);
      assert.equal(points.at(-1), end);
    }
  });
}

test('movement restarts the delay and release cancels the pending tail', () => {
  const s = session();
  const advance = createIdleStabilizer();
  const points = s.draftStrokeRef.current.points;
  for (let t = 0; t <= 100; t += 20) {
    s.stabilizerCursorRef.current = { x: -t, y: 2 };
    assert.equal(advance(s, 95, 1, t), true);
  }
  assert.equal(points.length, 1);
  assert.equal(advance(s, 95, 1, 150), true);
  assert.ok(points.at(-1).x < 3);
  s.draftStrokeRef.current = null;
  assert.equal(advance(s, 95, 1, 180), false);
  assert.equal(points.length, 2);
});

test('disabled smoothing, constrained strokes and shapes stay untouched', () => {
  for (const disable of [
    s => s.isDrawing = false,
    s => s.shiftLineAxisRef.current = 'h',
    s => s.draftStrokeRef.current.smoothing = 0,
    s => s.draftStrokeRef.current.tool = 'line',
    s => s.stabilizerCursorRef.current = null
  ]) {
    const s = session();
    const advance = createIdleStabilizer();
    advance(s, 95, 1, 0);
    disable(s);
    assert.equal(advance(s, 95, 1, 100), false);
    assert.equal(s.draftStrokeRef.current.points.length, 1);
  }
  assert.equal(createIdleStabilizer()(session(), 0, 1, 0), false);
});
