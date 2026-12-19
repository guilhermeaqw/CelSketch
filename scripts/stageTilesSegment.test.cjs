const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');

const original = require.extensions['.ts'];
require.extensions['.ts'] = (mod, file) => {
  const source = readFileSync(file, 'utf8');
  mod._compile(transformSync(source, { loader: 'ts', format: 'cjs' }).code, file);
};
global.Path2D = class {
  constructor() { this.rects = []; }
  rect(x, y, w, h) { this.rects.push({ x, y, w, h }); }
};
const { StageTiles } = require('../src/tiles/stageTiles.ts');
const { appendSamples } = require('../src/components/canvas/pointerInput.ts');
if (original) require.extensions['.ts'] = original;
else delete require.extensions['.ts'];

const CANVAS = { width: 1920, height: 1080 };

// One presented frame through the real StageTiles, as useStagePaint drives
// it: seed matrix every frame, finish after a composed paint.
function presenter(zoom) {
  const tiles = new StageTiles();
  const matrix = { a: zoom, d: zoom, e: 0, f: 0, b: 0, c: 0 };
  return (stroke, cursor = null) => {
    let rects = null;
    const ctx = {
      canvas: CANVAS, resetTransform() {},
      clip(path) { rects = path.rects; }
    };
    const finish = tiles.begin(ctx, stroke, cursor, 'view', matrix);
    if (finish) finish(matrix);
    const area = rects
      ? rects.reduce((sum, r) => sum + r.w * r.h, 0)
      : CANVAS.width * CANVAS.height;
    return { partial: !!rects, rects, pct: 100 * area / (CANVAS.width * CANVAS.height) };
  };
}

const ribbon = points => ({
  tool: 'brush', preset: 'sai_pen', size: 12, opacity: 1,
  smoothEdges: true, smoothing: 25, color: '#000000', points
});

// Lissajous wandering most of the canvas, same input as bench-perf.
function wandering(count, zoom) {
  const cx = CANVAS.width / 2 / zoom, cy = CANVAS.height / 2 / zoom;
  return Array.from({ length: count }, (_, i) => ({
    x: cx + Math.sin(i * 0.004) * (1500 * 0.55 / zoom),
    y: cy + Math.sin(i * 0.0063 + 1.3) * (800 * 0.55 / zoom),
    pressure: 0.6
  }));
}

test('long wandering ribbon stroke clips only the segment at fractional zoom', () => {
  for (const zoom of [0.25, 0.55, 1]) {
    const input = wandering(24000, zoom);
    const points = [];
    const stroke = ribbon(points);
    const present = presenter(zoom);
    let tip = null, frames = 0, full = 0, totalPct = 0, maxPct = 0;
    for (let i = 0; i < input.length && points.length < 20000; i += 10) {
      tip = appendSamples(points, input.slice(i, i + 10), 25, tip, zoom);
      const frame = present(stroke);
      frames++;
      if (!frame.partial) full++;
      totalPct += frame.pct;
      maxPct = Math.max(maxPct, frame.pct);
      // The clip always covers the new tip.
      const last = points[points.length - 1];
      assert.ok(frame.rects.some(r =>
        r.x <= last.x * zoom && last.x * zoom < r.x + r.w &&
        r.y <= last.y * zoom && last.y * zoom < r.y + r.h),
        `zoom ${zoom} frame ${frames} misses the tip`);
      if (zoom !== 1)
        assert.equal(frame.rects[0].x % 64, 0, 'fractional clip stays tile-anchored');
    }
    assert.equal(full, 0, `zoom ${zoom}: ${full} full frames in ${frames}`);
    assert.ok(totalPct / frames < 10,
      `zoom ${zoom}: avg repaint ${(totalPct / frames).toFixed(2)}%`);
    assert.ok(maxPct < 25, `zoom ${zoom}: max repaint ${maxPct.toFixed(2)}%`);
  }
});

test('segment clip covers the old and new stabilizer guide', () => {
  const zoom = 0.55;
  const points = Array.from({ length: 300 }, (_, i) =>
    ({ x: 1000 + i * 3, y: 900 + Math.sin(i / 9) * 60, pressure: 0.6 }));
  const stroke = ribbon(points);
  const present = presenter(zoom);
  present(stroke, { x: 1900, y: 900 });
  points.push({ x: 1910, y: 905, pressure: 0.6 });
  const frame = present(stroke, { x: 600, y: 300 });
  assert.ok(frame.partial);
  for (const guide of [{ x: 1900, y: 900 }, { x: 600, y: 300 }])
    assert.ok(frame.rects.some(r =>
      r.x <= guide.x * zoom && guide.x * zoom < r.x + r.w &&
      r.y <= guide.y * zoom && guide.y * zoom < r.y + r.h),
      `guide ${guide.x},${guide.y} outside the clip`);
});

test('a refused clip paints one full frame, then segments resume', () => {
  const zoom = 0.55;
  const input = wandering(6000, zoom);
  const points = [];
  const stroke = ribbon(points);
  const present = presenter(zoom);
  let tip = null;
  for (let i = 0; i < 2000; i += 10) {
    tip = appendSamples(points, input.slice(i, i + 10), 25, tip, zoom);
    present(stroke);
  }
  // One huge coalesced batch wandering the whole canvas: full frame once.
  tip = appendSamples(points, input.slice(2000, 5000), 25, tip, zoom);
  assert.equal(present(stroke).partial, false, 'huge segment refuses the clip');
  tip = appendSamples(points, input.slice(5000, 5010), 25, tip, zoom);
  const resumed = present(stroke);
  assert.ok(resumed.partial && resumed.pct < 25,
    `segment clip resumes at ${resumed.pct.toFixed(2)}%`);
  // Truncation replaces the path: full frame once, then segments resume.
  points.length = 40;
  assert.equal(present(stroke).partial, false, 'truncation refuses the clip');
  points.push({ x: points[39].x + 30, y: points[39].y + 10, pressure: 0.6 });
  assert.ok(present(stroke).partial, 'segment clip resumes after truncation');
});

test('dab truncation also recovers to segment clips', () => {
  const points = Array.from({ length: 200 }, (_, i) =>
    ({ x: 500 + i * 4, y: 500 + Math.sin(i / 7) * 80, pressure: 0.6 }));
  const stroke = {
    tool: 'brush', preset: 'sai_airbrush', size: 12, opacity: 1,
    color: '#000000', points
  };
  const present = presenter(0.55);
  assert.ok(present(stroke).partial);
  points.push({ x: 1305, y: 520, pressure: 0.6 });
  assert.ok(present(stroke).partial);
  points.length = 30;
  assert.equal(present(stroke).partial, false);
  points.push({ x: 650, y: 540, pressure: 0.6 });
  assert.ok(present(stroke).partial, 'dab segment clip resumes');
});

test('ribbon strokes the append painter cannot take stay cumulative', () => {
  const zoom = 0.55;
  const input = wandering(6000, zoom);
  const points = [];
  const stroke = { ...ribbon(points), smoothEdges: false };
  const present = presenter(zoom);
  let tip = null, sawFull = false;
  for (let i = 0; i < input.length && points.length < 5000; i += 10) {
    tip = appendSamples(points, input.slice(i, i + 10), 25, tip, zoom);
    if (!present(stroke).partial) sawFull = true;
  }
  assert.ok(sawFull, 'cumulative clip eventually refuses, as before');
});
