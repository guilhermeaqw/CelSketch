const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const hook = registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !spec.endsWith('.ts') ? spec + '.ts' : spec, context);
  }
});
const { paintSoftAirbrush } = require('../src/utils/softAirbrush.ts');
const { createLiveDabState, stepDabsIncremental } = require('../src/utils/dabSpacing.ts');
const { inkPressure, sizePressure } = require('../src/utils/pressureInk.ts');
hook.deregister();

const matrix = { a: .02, b: -.01, c: -.5, d: 1.25, e: 20, f: 300 };
const stroke = { size: 50, minSizeRatio: .2 };
const opacity = .35;

function render(t, brush, points, spacing, color) {
  let reads = 0, exponentials = 0, tips = 0;
  const transform = new Proxy(matrix, {
    get(target, key) { reads++; return target[key]; }
  });
  const marks = [];
  const ctx = {
    canvas: { width: 600, height: 400 },
    globalCompositeOperation: 'source-over',
    getTransform: () => transform,
    drawImage(tip, ...rect) { marks.push([...rect, this.globalAlpha]); }
  };
  const state = createLiveDabState();
  const previous = global.document;
  global.document = {
    createElement() {
      tips++;
      return { getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {}
      }) };
    }
  };
  const expm1 = Math.expm1;
  try {
    Math.expm1 = value => { exponentials++; return expm1(value); };
    paintSoftAirbrush(ctx, brush, points, state, color, opacity, spacing, true);
  } finally {
    Math.expm1 = expm1;
    if (previous === undefined) delete global.document;
    else global.document = previous;
  }
  t.diagnostic(`${marks.length} draws, ${exponentials} expm1, ${reads} matrix reads, ${tips} tips`);

  // Uncached reference, including the original projection and final partial dose.
  const expected = [];
  const reference = createLiveDabState();
  let alpha;
  stepDabsIncremental(points, spacing, reference, pt => {
    const p = Math.max(0, Math.min(1, pt.pressure));
    const width = brush.minSizeRatio + (1 - brush.minSizeRatio) * sizePressure(brush, p, pt);
    const r = Math.max(1.2, brush.size * (.28 + .42 * width));
    const flow = opacity * inkPressure(brush, p, p, pt);
    if (!(flow > 0)) return;
    const distance = pt.distance ?? Math.max(.65, brush.size * .12);
    alpha = -Math.expm1(-.58 * flow * Math.min(.65, distance / r));
    const m = matrix;
    const x = m.a * pt.x + m.c * pt.y + m.e;
    const y = m.b * pt.x + m.d * pt.y + m.f;
    const dx = r * (Math.abs(m.a) + Math.abs(m.c));
    const dy = r * (Math.abs(m.b) + Math.abs(m.d));
    if (x + dx < -1 || x - dx > 601 || y + dy < -1 || y - dy > 401) return;
    expected.push([pt.x - r, pt.y - r, 2 * r, 2 * r, alpha]);
  }, true);
  assert.deepEqual(marks, expected);
  assert.deepEqual(state, reference);
  assert.equal(ctx.globalAlpha, alpha);
  return { reads, exponentials, tips };
}

test('long steady airbrush reuses the full dose and projects with one matrix snapshot', t => {
  const points = Array.from({ length: 4097 }, (_, i) => ({ x: i * 6, y: 0, pressure: .7 }));
  points.push({ x: 4096 * 6 + 3, y: 0, pressure: .7 });
  const result = render(t, stroke, points, 6, '#112233');
  assert.equal(result.exponentials, 2);
  assert.equal(result.reads, 6);
});

test('time and position programs, clipping and eco spacing preserve every draw', t => {
  const pressureMapping = {
    sizeCode: [{ kind: 'noise', scale: 5, amount: .8, seed: 5 }],
    inkCode: [{ kind: 'time', wave: 'sine', frequency: 2, amount: .7 }]
  };
  const points = Array.from({ length: 700 }, (_, i) => ({
    x: i * 47, y: Math.sin(i / 50) * 300, pressure: .6, elapsedMs: i * 17
  }));
  render(t, { ...stroke, pressureMapping }, points, 6 * 1.55, '#334455');
});

test('fully clipped strokes advance alpha and spacing without creating a tip', t => {
  const points = [{ x: -50000, y: 0, pressure: .8 }, { x: -20000, y: 0, pressure: .4 }];
  assert.equal(render(t, stroke, points, 6, '#556677').tips, 0);
});
