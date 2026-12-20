const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { runInNewContext } = require('node:vm');

const code = buildSync({
  stdin: {
    contents: [
      "export { paintStampAppend, canAppendStamp, invalidateStampAppend } from './src/utils/stampAppend';",
      "export { visitStamp, createStampWalker, stepStampWalker } from './src/utils/stampGeometry';",
      "export { resampleByDistance } from './src/utils/brushGeometry';",
      "export { inkPressure } from './src/utils/pressureInk';"
    ].join('\n'),
    resolveDir: require('node:path').resolve(__dirname, '..')
  },
  bundle: true, platform: 'node', write: false
}).outputFiles[0].text;

// Decoded stamp frames: getCachedImage builds its own Image per data URL.
class FakeImage {
  constructor() { this.complete = true; this.naturalWidth = 40; this.naturalHeight = 30; }
  set src(value) { this.currentSrc = value; }
  get src() { return this.currentSrc; }
}
const sandbox = { module: { exports: {} }, Image: FakeImage, console, setTimeout, clearTimeout };
runInNewContext(code, sandbox);
const {
  paintStampAppend, canAppendStamp, visitStamp,
  createStampWalker, stepStampWalker, resampleByDistance, inkPressure
} = sandbox.module.exports;

function fakeCtx(width = 1600, height = 1200) {
  const ops = [];
  const ctx = {
    canvas: { width, height },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    ops,
    clearRect(...args) { ops.push(['clear', ...args]); },
    drawImage(img, ...args) {
      ops.push(['draw', ctx.globalAlpha, ctx.globalCompositeOperation, ...args]);
    },
    save() { ops.push(['save']); },
    restore() { ops.push(['restore']); },
    translate(x, y) { ops.push(['translate', x, y]); },
    rotate(angle) { ops.push(['rotate', angle]); },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, rect() {},
    clip() { ops.push(['clip']); }
  };
  return ctx;
}

function stampStroke(points, stampExtra = {}, strokeExtra = {}) {
  return {
    id: 'stamp-1', tool: 'brush', preset: 'sai_pen', color: '#123456',
    size: 36, minSizeRatio: 0.2, opacity: 0.8, smoothing: 35,
    pressureMapping: {
      size: [0.1, 1], opacity: [0.2, 1], seed: 7,
      stamp: {
        frames: ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'],
        durations: [120, 80], speed: 1, spacing: 85, ...stampExtra
      }
    },
    points, ...strokeExtra
  };
}

function walkPoints(count, seed = 1) {
  let state = seed * 2654435761 >>> 0;
  const rand = () => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
  const points = [{ x: 100, y: 600, pressure: 0.4, elapsedMs: 0 }];
  let angle = 0;
  for (let i = 1; i < count; i++) {
    angle += (rand() - 0.5) * 0.9;
    const step = 2 + rand() * 26;
    const prev = points[i - 1];
    points.push({
      x: prev.x + Math.cos(angle) * step,
      y: prev.y + Math.sin(angle) * step,
      pressure: 0.15 + rand() * 0.85,
      elapsedMs: i * 9
    });
  }
  return points;
}

test('walker emits the exact resampleByDistance prefix in growing batches', () => {
  for (const spacing of [0.65, 3.7, 17.3, 90]) {
    for (const seed of [1, 2, 3]) {
      const all = walkPoints(240, seed);
      const walker = createStampWalker();
      const emitted = [];
      const live = [];
      for (const point of all) {
        live.push(point);
        assert.equal(stepStampWalker(walker, live, spacing, dab => emitted.push(dab)), true);
      }
      const oneShot = resampleByDistance(all, spacing);
      // Identical dabs, except the one-shot may add the endpoint dab.
      assert.ok(oneShot.length - emitted.length === 0 || oneShot.length - emitted.length === 1,
        `spacing ${spacing} seed ${seed}: ${emitted.length} vs ${oneShot.length}`);
      for (let i = 0; i < emitted.length; i++) {
        assert.equal(emitted[i].x, oneShot[i].x);
        assert.equal(emitted[i].y, oneShot[i].y);
        assert.equal(emitted[i].pressure, oneShot[i].pressure);
        assert.equal(emitted[i].elapsedMs, oneShot[i].elapsedMs);
      }
      if (oneShot.length > emitted.length) {
        const endpoint = oneShot[oneShot.length - 1];
        const last = all[all.length - 1];
        assert.equal(endpoint.x, last.x);
        assert.equal(endpoint.y, last.y);
      }
    }
  }
});

test('walker spreads an extreme jump exactly like the one-shot resample', () => {
  const all = [
    { x: 0, y: 0, pressure: 0.5, elapsedMs: 0 },
    { x: 400000, y: 300000, pressure: 1, elapsedMs: 50 },
    { x: 400030, y: 300010, pressure: 0.8, elapsedMs: 60 }
  ];
  const walker = createStampWalker();
  const emitted = [];
  const live = [];
  for (const point of all) {
    live.push(point);
    assert.equal(stepStampWalker(walker, live, 10, dab => emitted.push(dab)), true);
  }
  const oneShot = resampleByDistance(all, 10);
  assert.ok(oneShot.length - emitted.length <= 1);
  for (let i = 0; i < emitted.length; i++) {
    assert.equal(emitted[i].x, oneShot[i].x);
    assert.equal(emitted[i].y, oneShot[i].y);
  }
});

test('append frames stamp only new dabs, identical to the one-shot sequence', () => {
  const modulation = {
    x: [{ kind: 'noise', scale: 24, amount: 0.6, seed: 3 }],
    rotation: [{ kind: 'time', wave: 'sine', frequency: 2, amount: 0.8 }],
    aspect: [{ kind: 'curve', curve: [0.2, 0.9] }]
  };
  const weightCode = [{ kind: 'curve', curve: [0.3, 1] }];
  const all = walkPoints(300, 5);
  const live = [];
  const stroke = stampStroke(live, { modulation, weightCode });
  const ctx = fakeCtx();
  const base = { width: 1600, height: 1200 };
  let frames = 0;
  for (const point of all) {
    live.push(point);
    const before = ctx.ops.length;
    assert.equal(paintStampAppend(ctx, stroke, () => base, 'base:1'), true);
    const frameDraws = ctx.ops.slice(before).filter(op => op[0] === 'draw').length;
    // Per-frame work is the new segment only, never the whole stroke.
    assert.ok(frameDraws <= 6, `frame ${frames} stamped ${frameDraws} dabs`);
    frames++;
  }
  // Dab draws carry x/y/w/h; the one base restore draw carries only x/y.
  const appendDraws = ctx.ops.filter(op => op[0] === 'draw' && op.length === 7);

  // One-shot committed sequence for the same stroke.
  const oneShot = [];
  visitStamp(stroke, stroke.pressureMapping.stamp, (img, pt, x, y, w, h, angle, weight) => {
    oneShot.push({ x, y, w, h, angle, weight, pt });
  });
  assert.ok(oneShot.length - appendDraws.length === 0 || oneShot.length - appendDraws.length === 1,
    `${appendDraws.length} append dabs vs ${oneShot.length} one-shot`);
  for (let i = 0; i < appendDraws.length; i++) {
    const [, alpha, , dx, dy, dw, dh] = appendDraws[i];
    assert.equal(alpha, stroke.opacity * oneShot[i].weight *
      inkPressure(stroke, oneShot[i].pt.pressure ?? 1, 1, oneShot[i].pt));
    const expected = oneShot[i];
    if (expected.angle) {
      // Rotated dabs draw at (-w/2, -h/2) under a translate/rotate pair.
      assert.equal(dx, -expected.w / 2);
      assert.equal(dy, -expected.h / 2);
    } else {
      assert.equal(dx, expected.x - expected.w / 2);
      assert.equal(dy, expected.y - expected.h / 2);
    }
    assert.equal(dw, expected.w);
    assert.equal(dh, expected.h);
  }
});

test('eligibility refuses overlays, symmetry copies and non-stamp strokes', () => {
  const points = walkPoints(10);
  assert.equal(canAppendStamp(stampStroke(points)), true);
  assert.equal(canAppendStamp(stampStroke(points, {
    overlays: [{ frames: ['data:,x'], durations: [100], speed: 1, spacing: 50 }]
  })), false);
  assert.equal(canAppendStamp(stampStroke(points, {}, { mirroredStampWidth: 800 })), false);
  const plain = stampStroke(points);
  delete plain.pressureMapping.stamp;
  assert.equal(canAppendStamp(plain), false);
  assert.equal(canAppendStamp(stampStroke(points, {}, { tool: 'eraser' })), true);
});

test('a mutated tail or new base restarts from the base instead of appending', () => {
  const live = walkPoints(60, 9);
  const stroke = stampStroke(live);
  const ctx = fakeCtx();
  const base = { width: 1600, height: 1200 };
  assert.equal(paintStampAppend(ctx, stroke, () => base, 'base:1'), true);
  live.push({ x: 900, y: 900, pressure: 1, elapsedMs: 999 });
  ctx.ops.length = 0;
  assert.equal(paintStampAppend(ctx, stroke, () => base, 'base:1'), true);
  assert.ok(!ctx.ops.some(op => op[0] === 'clear'), 'append frame must not restore the base');
  // Base changed under the draft: full restore + restamp.
  ctx.ops.length = 0;
  assert.equal(paintStampAppend(ctx, stroke, () => base, 'base:2'), true);
  assert.ok(ctx.ops.some(op => op[0] === 'clear'), 'new base must restore the surface');
});
