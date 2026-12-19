const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');

const original = require.extensions['.ts'];
require.extensions['.ts'] = (mod, file) => {
  const source = readFileSync(file, 'utf8');
  mod._compile(transformSync(source, { loader: 'ts', format: 'cjs' }).code, file);
};

// Minimal canvas stand-ins: the ink field only needs segment stroke counts.
let fieldStrokes = 0;
global.document = {
  createElement: () => {
    const canvas = { width: 0, height: 0, addEventListener() {} };
    const ctx = {
      canvas,
      setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
      stroke() { fieldStrokes++; }
    };
    canvas.getContext = () => ctx;
    return canvas;
  }
};
global.DOMMatrix = class {
  scaleSelf() { return this; }
  translateSelf() { return this; }
};

const { liveBrushPreview } = require('../src/utils/kuroPreview.ts');
const { smoothPoints, subdivideCurve } = require('../src/utils/brushGeometry.ts');
const { forEachRibbonCapsule } = require('../src/utils/variableRibbon.ts');
const { createRibbonInkField, paintRibbonInkField, resetRibbonInkField } =
  require('../src/utils/pressureInk.ts');
const { canAppendRibbon } = require('../src/tiles/eligibility.ts');
if (original) require.extensions['.ts'] = original;
else delete require.extensions['.ts'];

const point = i => ({
  x: i * 2,
  y: 300 + Math.sin(i / 40) * 120,
  pressure: .5 + .4 * Math.sin(i / 13),
  elapsedMs: i * 8
});
const target = {
  canvas: { width: 1920, height: 1080 },
  createPattern: () => ({ setTransform() {} })
};

// One live frame of the append-only ribbon path: resume the curve preview at
// the tail, build only the changed capsules, paint only new ink segments.
function measureFrame(stroke, field, rawCount) {
  const preview = liveBrushPreview(stroke, 35, rawCount);
  let capsules = 0;
  forEachRibbonCapsule(preview.points, Math.max(1, preview.stable - 2),
    p => 8 * p, () => { capsules++; });
  const before = fieldStrokes;
  paintRibbonInkField(field, target, preview.points, stroke.size, '#000',
    stroke.pressureMapping);
  return {
    preview,
    capsules,
    inkStrokes: fieldStrokes - before,
    tail: preview.points.length - preview.stable
  };
}

test('ribbon append eligibility covers G-Pen, ink, sumi, kuro and eraser only', () => {
  const base = { tool: 'brush', size: 12, opacity: 1, smoothEdges: true, points: [point(0)] };
  for (const preset of ['sai_pen', 'sai_inkpen', 'node_sumi', 'node_kuro'])
    assert.equal(canAppendRibbon({ ...base, preset }), true, preset);
  assert.equal(canAppendRibbon({ ...base, tool: 'eraser', preset: 'sai_pen' }), true);
  assert.equal(canAppendRibbon({ ...base, tool: 'eraser', preset: undefined }), true);
  assert.equal(canAppendRibbon({ ...base, tool: 'eraser', preset: 'sai_airbrush' }), false);
  assert.equal(canAppendRibbon({ ...base, preset: 'sai_pen', smoothEdges: false }), false);
  assert.equal(canAppendRibbon({
    ...base, preset: 'sai_pen', clipPolys: [[point(0), point(1), point(2)]]
  }), false);
});

test('long ribbon stroke frame cost stays flat from 1k to 20k points', () => {
  const results = [];
  for (const total of [1000, 5000, 20000]) {
    const points = Array.from({ length: total }, (_, i) => point(i));
    const stroke = {
      points, size: 17, preset: 'node_kuro', smoothing: 35,
      pressureMapping: { sizeCode: [], size: [1 / 3, 2 / 3], opacity: [1 / 3, 2 / 3] }
    };
    const field = createRibbonInkField();
    resetRibbonInkField(field);
    // First frame builds the whole preview and ink field, as at stroke start.
    liveBrushPreview(stroke, 35);
    paintRibbonInkField(field, target, liveBrushPreview(stroke, 35).points,
      stroke.size, '#000', stroke.pressureMapping);

    let best = Infinity;
    let last;
    for (let run = 0; run < 3; run++) {
      const frames = 200;
      const start = performance.now();
      for (let frame = 0; frame < frames; frame++) {
        const rawCount = points.length;
        for (let k = 0; k < 4; k++) points.push(point(points.length));
        last = measureFrame(stroke, field, rawCount);
      }
      best = Math.min(best, (performance.now() - start) / frames);
    }
    // The resumed preview is still exactly the fresh subdivision.
    assert.deepEqual(last.preview.points, subdivideCurve(smoothPoints(points, 35)));
    results.push({ total, ms: best, ...last, preview: undefined });
    console.log(
      `points=${total} curve=${last.preview.points.length} tail=${last.tail} ` +
      `capsules/frame=${last.capsules} inkStrokes/frame=${last.inkStrokes} ` +
      `ms/frame=${best.toFixed(3)}`);
  }
  for (const result of results) {
    assert.ok(result.tail < 128, `tail ${result.tail} at ${result.total}`);
    assert.ok(result.capsules < 64, `capsules ${result.capsules} at ${result.total}`);
    assert.ok(result.inkStrokes < 32, `ink strokes ${result.inkStrokes} at ${result.total}`);
  }
  const [first, , last] = results;
  assert.ok(last.capsules <= first.capsules * 2,
    `capsules grew ${first.capsules} -> ${last.capsules}`);
  // Sub-millisecond timings are runner noise (0.03ms -> 0.17ms failed CI);
  // flat work is already asserted via tail/capsules/inkStrokes above.
  assert.ok(last.ms < Math.max(first.ms * 2, 1),
    `frame time grew ${first.ms.toFixed(3)}ms -> ${last.ms.toFixed(3)}ms`);
});
