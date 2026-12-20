const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const hook = registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const { paintSoftAirbrush } = require('../src/utils/softAirbrush.ts');
const { createLiveDabState, dabSpacingFor } = require('../src/utils/dabSpacing.ts');
const { canRenderLiveIncremental } = require('../src/utils/dabEligibility.ts');
hook.deregister();

const stroke = { tool: 'brush', preset: 'air_soft', size: 50, minSizeRatio: 1 };
const point = (x, pressure = 1) => ({ x, y: 0, pressure });

function draw(points, split = false, eco = 1) {
  const state = createLiveDabState();
  const marks = [];
  const ctx = {
    drawImage(tip, x, y, width) {
      marks.push({ tip, x: x + width / 2, alpha: this.globalAlpha });
    }
  };
  const spacing = dabSpacingFor(stroke.preset, stroke.size, eco);
  const paint = (pts, final) =>
    paintSoftAirbrush(ctx, stroke, pts, state, '#123456', .35, spacing, final);
  const previous = global.document;
  global.document = {
    createElement: () => ({
      getContext() {
        return {
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: image => { this.data = image.data; }
        };
      }
    })
  };
  try {
    if (split) for (let i = 1; i < points.length; i++) paint(points.slice(0, i), false);
    paint(points, true);
    return marks;
  } finally {
    if (previous === undefined) delete global.document;
    else global.document = previous;
  }
}

test('ponta radial reutilizada, sem degrau na borda', () => {
  const [{ tip }, next] = draw([point(0), point(12)]);
  assert.equal(tip, next.tip);
  const r = Math.floor(tip.width / 2);
  const alpha = (x, y) => tip.data[((r + y) * tip.width + r + x) * 4 + 3];
  assert.equal(alpha(0, 0), 255);
  for (let i = 1; i <= r; i++) {
    assert.equal(alpha(i, 0), alpha(0, -i));
    assert.ok(alpha(i, 0) <= alpha(i - 1, 0));
  }
  assert.ok(alpha(r / 2, 0) < 120);
  assert.equal(alpha(r - 1, 0), 0);
  assert.equal(alpha(r, r), 0);
});

test('pressão modula o fluxo mesmo com diâmetro fixo', () => {
  const tap = p => draw([point(0, p)])[0].alpha;
  assert.equal(draw([point(0, 0)]).length, 0);
  assert.ok(tap(.25) < tap(1) && tap(1) < .1);
  assert.equal(draw([point(0)], false, 1.55)[0].alpha, tap(1));
});

test('fluxo por distância independe dos eventos e pondera o trecho final', () => {
  assert.ok(canRenderLiveIncremental(stroke));
  const points = [0, 2, 2, 7, 11, 15].map(x => point(x));
  const marks = draw(points, true);
  assert.deepEqual(marks, draw([point(0), point(15)]));
  assert.deepEqual(marks.map(m => m.x), [0, 6, 12, 15]);
  const full = marks[1].alpha;
  const half = marks[3].alpha;
  assert.ok(Math.abs(1 - (1 - half) ** 2 - full) < 1e-12);
});
