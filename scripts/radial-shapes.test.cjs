const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { symmetryCopies } = require('../src/utils/symmetry.ts');

// Load just the renderer and its dependencies in memory, without the editor.
const sandbox = { Image: class {} };
const code = require('esbuild').buildSync({
  entryPoints: [path.resolve(__dirname, '../src/utils/canvasRenderer.ts')],
  bundle: true, write: false, format: 'iife', globalName: 'renderer'
}).outputFiles[0].text;
vm.runInNewContext(code, sandbox);

// The default pen draws capsules. Their arc centers follow the shape outline.
function renderedPoints(stroke) {
  const points = [];
  const record = (x, y) => points.push([x, y]);
  const noop = () => {};
  sandbox.renderer.renderStroke({
    save: noop, restore: noop, beginPath: noop, closePath: noop, fill: noop,
    moveTo: stroke.filled ? record : noop, lineTo: record, arc: record
  }, stroke);
  assert.ok(points.length > 0);
  return points;
}

const settings = { mode: 'radial', sectors: 8, x: -13, y: 28 };
const base = {
  id: 'shape', size: 2, opacity: 1, color: '#112233', polygonSides: 5,
  points: [{ x: 101, y: 9 }, { x: 21, y: 33 }]
};

function checkRotation(stroke, options = settings) {
  const original = renderedPoints(stroke);
  const copies = symmetryCopies(stroke, options, 400, 300);
  assert.equal(copies.length, options.sectors - 1);
  copies.forEach((copy, i) => {
    const actual = renderedPoints(JSON.parse(JSON.stringify(copy)));
    assert.equal(actual.length, original.length);
    const angle = 2 * Math.PI * (i + 1) / options.sectors;
    original.forEach(([x, y], j) => {
      const r = Math.hypot(x - options.x, y - options.y);
      const theta = Math.atan2(y - options.y, x - options.x) + angle;
      const dx = actual[j][0] - options.x - r * Math.cos(theta);
      const dy = actual[j][1] - options.y - r * Math.sin(theta);
      assert.ok(Math.hypot(dx, dy) < 1e-8, `sector ${i + 1}, point ${j}`);
    });
  });
}

for (const tool of ['rectangle', 'ellipse', 'polygon', 'star', 'line', 'arrow']) {
  for (const filled of [false, true]) {
    if (tool === 'line' && filled) continue;
    test(`radial ${tool} ${filled ? 'fill' : 'outline'}`, () => {
      checkRotation({ ...base, tool, filled });
    });
  }
}

test('rotations accumulate without changing the source or moving the selection', () => {
  const stroke = { ...base, tool: 'ellipse', filled: true, shapeRotationRad: 0.37 };
  const before = structuredClone(stroke);
  checkRotation(stroke, { ...settings, sectors: 7 });
  assert.deepEqual(stroke, before);
  const clipPolys = [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]];
  for (const copy of symmetryCopies({ ...stroke, clipPolys }, settings, 400, 300)) {
    assert.deepEqual(copy.clipPolys, clipPolys);
  }
});
