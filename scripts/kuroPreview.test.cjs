const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');

const original = require.extensions['.ts'];
require.extensions['.ts'] = (mod, file) => {
  const source = readFileSync(file, 'utf8');
  mod._compile(transformSync(source, { loader: 'ts', format: 'cjs' }).code, file);
};
const { kuroPreview } = require('../src/utils/kuroPreview.ts');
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
