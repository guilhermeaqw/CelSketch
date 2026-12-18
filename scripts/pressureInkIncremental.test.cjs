const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const source = fs.readFileSync(require.resolve('../src/utils/pressureInk.ts'), 'utf8');
const js = ts.transpile(source, {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS});
let evaluations = 0, strokes = 0;
const context = {
  setTransform(){}, clearRect(){}, beginPath(){}, moveTo(){}, lineTo(){},
  stroke(){ strokes++; }, createPattern(){ return null; }
};
const canvas = {width: 0, height: 0, addEventListener(){}, getContext: () => context};
context.canvas = canvas;
const ink = {};
new Function('exports', 'require', 'document', js)(ink, () => ({
  evaluate(code, pressure){ evaluations++; return pressure; }
}), {createElement: () => canvas});

const mapping = {inkCode: [], opacity: [0, 1]};
const points = Array.from({length: 4097}, (_, i) => ({
  x: i % 100, y: 0, pressure: i % 2 ? .9 : .1
}));
function render(n, live = true) {
  strokes = evaluations = 0;
  ink.ribbonInk(context, points.slice(0, n), 8, '#000', mapping, live);
  return [evaluations, strokes];
}
// Alternating pressure selects every point, even when the preview step changes.
// Only the new point needs evaluation when the old endpoint remains selected.
for (const n of [150, 1200, 4095]) {
  render(n);
  assert.deepEqual(render(n + 1), [1, 2]);
}
assert.deepEqual(render(4097, false), [4096, 8192]);
assert.deepEqual(render(1200), [1199, 2398]);
