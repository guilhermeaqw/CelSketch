const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');

const original = require.extensions['.ts'];
require.extensions['.ts'] = (mod, file) => {
  const source = readFileSync(file, 'utf8');
  mod._compile(transformSync(source, { loader: 'ts', format: 'cjs' }).code, file);
};
const { kuroPreview, liveBrushPreview } = require('../src/utils/kuroPreview.ts');
const { smoothPoints, subdivideCurve } = require('../src/utils/brushGeometry.ts');
const { sizePressure } = require('../src/utils/pressureInk.ts');
const { dryGraph } = require('../src/utils/dryBrushes.ts');
const { compileProgram } = require('../src/utils/brushProgram.ts');
if (original) require.extensions['.ts'] = original;
else delete require.extensions['.ts'];

const point = i => ({
  x: i * 4, y: Math.sin(i / 3) * 20, pressure: (i % 9) / 9, elapsedMs: i * 8
});

test('Kuro preview matches fresh subdivision through edits, hooks and truncation', () => {
  const points = [];
  const check = strength => {
    const expected = subdivideCurve(smoothPoints(points, strength));
    assert.deepEqual(kuroPreview({ points }, strength).points, expected);
  };
  for (let i = 0; i < 90; i++) {
    points.push(point(i));
    check(75);
  }
  points.push({ ...points.at(-1), x: points.at(-1).x - 1 });
  check(75);
  for (const strength of [0, 35, 80]) {
    check(strength);
    points[4].x += 1;
    points[7].pressure += .01;
    delete points[9].elapsedMs;
    check(strength);
    points.splice(-10);
    check(strength);
  }
  points.push(...Array.from({ length: 2050 }, (_, i) => point(i)));
  check(0);
});

test('Kuro reuses procedural widths only for matching inputs and rebuilds the tip', () => {
  const { graph } = dryGraph('node_kuro');
  const sizeCode = compileProgram(graph, graph.outputs[0], [[0, 1], [0, 1], [0, 1]]);
  const stroke = {
    points: Array.from({ length: 60 }, (_, i) => point(i)),
    size: 17, pressureMapping: { sizeCode, seed: 3 }
  };
  function paint(changed = -1) {
    const { points, cacheRadius } = kuroPreview(stroke, 35);
    let calls = 0;
    const width = (p, i) => stroke.size * sizePressure(stroke, p, points[i]);
    const cached = cacheRadius((p, i) => {
      calls++;
      return width(p, i);
    });
    points.forEach((pt, i) => {
      const pressure = i === changed ? .123 : pt.pressure;
      assert.equal(cached(pressure, i, points.length), width(pressure, i));
    });
    return { calls, length: points.length };
  }
  paint();
  stroke.points.push(point(60));
  const next = paint(3);
  assert.ok(next.calls > 0 && next.calls < next.length / 2);
  for (const change of [
    () => stroke.pressureMapping.seed++,
    () => stroke.size++,
    () => stroke.pressureMapping.sizeCode = sizeCode.slice()
  ]) {
    change();
    const result = paint();
    assert.equal(result.calls, result.length);
  }
});

test('long Kuro preserves the stable prefix across the old cutoff and invalidates edits', () => {
  const points = Array.from({ length: 2048 }, (_, i) => point(i));
  const stroke = { points, size: 18, pressureMapping: { sizeCode: [] } };
  function check(strength) {
    const preview = kuroPreview(stroke, strength);
    assert.deepEqual(preview.points, subdivideCurve(smoothPoints(points, strength)));
    let calls = 0;
    const width = preview.cacheRadius((p, i) => {
      calls++;
      return preview.points[i].x + p;
    });
    preview.points.forEach((pt, i) => {
      assert.equal(width(pt.pressure, i, preview.points.length), pt.x + pt.pressure);
    });
    return calls;
  }
  for (const strength of [75, 0, 35]) {
    check(strength);
    points.push(point(points.length));
    assert.ok(check(strength) < 60);
    points[1500].x += 3;
    points[1501].pressure = .34;
    delete points[1502].elapsedMs;
    check(strength);
    points.pop();
    check(strength);
  }
  for (let i = points.length; i < 8192; i++) points.push(point(i));
  check(75);
  points.push(point(8192));
  assert.ok(check(75) > 8192);
  points.pop();
  check(75);
});

test('long Kuro only smooths the affected tail after spacing', t => {
  const points = Array.from({ length: 3200 }, (_, i) => point(i));
  const stroke = { points };
  for (const strength of [35, 75]) {
    kuroPreview(stroke, strength);
    points.push(point(points.length));
    const hypot = t.mock.method(Math, 'hypot', Math.hypot);
    const preview = kuroPreview(stroke, strength);
    const calls = hypot.mock.callCount();
    hypot.mock.restore();
    // One linear spacing scan plus bounded hook, smoothing and subdivision work.
    assert.ok(calls < points.length + 32, String(calls));
    assert.deepEqual(preview.points, subdivideCurve(smoothPoints(points, strength)));
    points.splice(-4);
    delete points.at(-1).pressure;
    for (let repeat = 0; repeat < 2; repeat++) {
      assert.deepEqual(kuroPreview(stroke, strength).points, subdivideCurve(smoothPoints(points, strength)));
    }
  }
});

test('live brushes share stable geometry without sharing cached widths between presets', () => {
  const points = Array.from({ length: 512 }, (_, i) => point(i));
  const stroke = { points, size: 12, preset: 'node_kuro', pressureMapping: { sizeCode: [] } };
  let last = liveBrushPreview(stroke, 75);
  assert.equal(typeof last.cacheRadius, 'function');
  for (const preset of ['sai_pen', 'sai_inkpen', 'node_sumi', 'node_kuro']) {
    stroke.preset = preset;
    if (preset === 'node_kuro') delete stroke.pressureMapping;
    points.push(point(points.length));
    const next = liveBrushPreview(stroke, 75);
    if (!stroke.pressureMapping) assert.equal(next.cacheRadius, undefined);
    else {
      let calls = 0;
      const width = next.cacheRadius(() => { calls++; return preset.length; });
      assert.equal(width(.5,100,next.points.length),preset.length);
      assert.equal(width(.5,100,next.points.length),preset.length);
      assert.equal(calls,1);
    }
    assert.equal(next.points[100], last.points[100]);
    assert.deepEqual(next.points, subdivideCurve(smoothPoints(points, 75)));
    last = next;
  }
  points[1].elapsedMs++;
  points[3].pressure = .81;
  points.splice(-8);
  assert.deepEqual(liveBrushPreview(stroke, 75).points, subdivideCurve(smoothPoints(points, 75)));
});

test('same-frame preview repeat returns the identical stable prefix', () => {
  const points = Array.from({ length: 400 }, (_, i) => point(i));
  const stroke = { points, size: 12, preset: 'sai_pen' };
  kuroPreview(stroke, 35);
  const rawCount = points.length;
  for (let i = 0; i < 6; i++) points.push(point(points.length));
  // The stage clip asks first, the ribbon painter second, same append point.
  const clip = liveBrushPreview(stroke, 35, rawCount);
  const paint = liveBrushPreview(stroke, 35, rawCount);
  assert.equal(paint.points, clip.points);
  assert.equal(paint.stable, clip.stable);
  assert.ok(clip.stable < clip.points.length - 4,
    `stable ${clip.stable} of ${clip.points.length} leaves a real tail`);
  assert.deepEqual(clip.points, subdivideCurve(smoothPoints(points, 35)));
  // Appending more recomputes and advances the stable prefix.
  const nextRaw = points.length;
  for (let i = 0; i < 6; i++) points.push(point(points.length));
  const next = liveBrushPreview(stroke, 35, nextRaw);
  assert.ok(next.stable > clip.stable);
  assert.deepEqual(next.points, subdivideCurve(smoothPoints(points, 35)));
});

test('Fio de Nanquim folds its width graph into a curve without procedural ink', () => {
  const { graph, positions } = dryGraph('fio_ink');
  assert.equal(positions.length, graph.nodes.length + 4);
  assert.equal(graph.outputs[1], 2);
  const linear = [1/3, 2/3];
  assert.equal(compileProgram(graph, graph.outputs[0], [linear,linear,linear]), undefined);
  assert.equal(graph.nodes[graph.outputs[0]-3].name, 'Largura da pena');
});
