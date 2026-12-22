const { test } = require('node:test');
const assert = require('node:assert/strict');
const { transformSync } = require('esbuild');
const { readFileSync } = require('node:fs');

const metrics = { measureText: line => ({ width: line === 'WW' ? 36 : 12 }) };
const document = { createElement: () => ({ getContext: () => metrics }) };
function load(path, deps = {}) {
  const source = readFileSync(require.resolve('../src/' + path + '.ts'), 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  const mod = { exports: {} };
  new Function('module', 'require', 'document', code)(mod, id => deps[id] ?? {}, document);
  return mod.exports;
}
const text = load('utils/textTransform');
const shared = { '../../utils/textTransform': text };
const { frameTransformBounds } = load('components/stage/transformSource', shared);
const { mapStrokesToQuadPure } = load('components/canvas/transformHelpers', {
  ...shared, './perspectiveTransform': load('components/canvas/perspectiveTransform')
});
const { renderStroke } = load('utils/strokePainter', {
  './textTransform': text, './brushCatalog': { isSmudge: () => false }
});
const stroke = {
  tool: 'text', text: 'iiii\r\nWW', fontSize: 20, fontBold: true, fontItalic: true,
  points: [{ x: 10, y: 20, pressure: 0.5 }]
};
const bounds = st => frameTransformBounds([st], 500, 500);
const map = (st, quad) => mapStrokesToQuadPure([st], bounds(st), quad, 500, 500)[0];
const rotated = {
  tl: { x: 52, y: 26 }, tr: { x: 52, y: 62 },
  br: { x: 4, y: 62 }, bl: { x: 4, y: 26 }
};
function close(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) < 1e-8, n + ' vs ' + expected[i]));
}

test('Ctrl+T measures the widest line in the painted font, independent of character count', () => {
  assert.deepEqual(bounds(stroke), { minX: 10, minY: 20, maxX: 46, maxY: 68 });
  assert.equal(metrics.font, 'italic bold 20px "Segoe UI", sans-serif');
});

test('quarter turn keeps pivot (28,44) and paints both lines in local coordinates', () => {
  const result = map(stroke, rotated);
  close(Object.values(bounds(result)), [4, 26, 52, 62]);
  const calls = [];
  const ctx = {
    save() {}, restore() { calls.push('restore'); },
    transform(...args) { calls.push(args); },
    fillText(...args) { calls.push(args); }
  };
  renderStroke(ctx, result);
  close(calls.shift(), [0, 1, -1, 0, 52, 26]);
  assert.deepEqual(calls, [['iiii', 0, 0], ['WW', 0, 24], 'restore']);
  assert.equal(ctx.font, metrics.font);
  assert.equal(result.points[0].pressure, 0.5);
  assert.equal(stroke.textMatrix, undefined);
  assert.equal(stroke.points[0].x, 10);
});

test('reopening Ctrl+T composes independent scales with rotation around the fixed corner', () => {
  const previous = JSON.parse(JSON.stringify(map(stroke, rotated)));
  const result = map(previous, {
    tl: { x: 4, y: 26 }, tr: { x: 100, y: 26 },
    br: { x: 100, y: 44 }, bl: { x: 4, y: 44 }
  });
  close(result.textMatrix, [0, 0.5, -2, 0]);
  close(Object.values(bounds(result)), [4, 26, 100, 44]);
  assert.equal(result.fontSize, 20);
  assert.equal(result.text, stroke.text);
});

test('horizontal reflection maps clipping and glyphs together without changing the source', () => {
  const source = { ...stroke, clipPolys: [[{ x: 12, y: 24 }]] };
  const result = map(source, {
    tl: { x: 46, y: 20 }, tr: { x: 10, y: 20 },
    br: { x: 10, y: 68 }, bl: { x: 46, y: 68 }
  });
  close(result.textMatrix, [-1, 0, 0, 1]);
  assert.deepEqual(result.clipPolys[0][0], { x: 44, y: 24 });
  assert.equal(source.clipPolys[0][0].x, 12);
});

const {shapePaths}=load('utils/shapePaths',{
  '../components/canvas/perspectiveTransform':load('components/canvas/perspectiveTransform')
});

test('ellipse keeps both axes through rotation, perspective and repeat resizing',()=>{
  const ellipse={tool:'ellipse',size:600,points:[{x:0,y:0},{x:100,y:100}]};
  const diamond={tl:{x:50,y:0},tr:{x:100,y:50},br:{x:50,y:100},bl:{x:0,y:50}};
  const rotated=map(ellipse,diamond);
  const outline=shapePaths(rotated).outlines[0];
  assert.ok(rotated.size>400);
  for(const p of outline)assert.ok(Math.abs(Math.hypot(p.x-50,p.y-50)-Math.sqrt(1250))<.0001);
  const rect={tl:{x:0,y:0},tr:{x:200,y:0},br:{x:200,y:100},bl:{x:0,y:100}};
  const resized=map(rotated,rect);
  for(const p of shapePaths(resized).outlines[0])
    assert.ok(Math.abs(Math.hypot((p.x-100)/2,p.y-50)-Math.sqrt(1250))<.0001);
  const skew=map({...ellipse,filled:true},{...rect,tr:{x:160,y:25}});
  assert.ok(shapePaths(skew).fill.every(p=>Number.isFinite(p.x+p.y)));
  const flat=map(ellipse,rect);
  assert.equal(flat.points.length,2);
  assert.equal(flat.size,900);
});
