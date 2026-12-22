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
const { SparseDirty } = require('../src/tiles/sparseDirty.ts');
if (original) require.extensions['.ts'] = original;
else delete require.extensions['.ts'];

const CANVAS = { width: 1920, height: 1080 };

// Drive StageTiles as useStagePaint does: begin+finish per presented
// frame, then beginPenUp on release. Area is the clipped screen share;
// no clip means the full-canvas fallback (100%).
function presenter(zoom) {
  const tiles = new StageTiles();
  const matrix = { a: zoom, d: zoom, e: 0, f: 0, b: 0, c: 0 };
  const frame = (run) => {
    let rects = null;
    const ctx = {
      canvas: CANVAS, resetTransform() {},
      clip(path) { rects = path.rects; }
    };
    const finish = run(ctx);
    if (finish) finish(matrix);
    const area = rects
      ? rects.reduce((sum, r) => sum + r.w * r.h, 0)
      : CANVAS.width * CANVAS.height;
    return { partial: !!rects, rects, pct: 100 * area / (CANVAS.width * CANVAS.height) };
  };
  return {
    present: (stroke, cursor = null) =>
      frame(ctx => tiles.begin(ctx, stroke, cursor, 'view', matrix)),
    penUp: (view = 'view', halo = 0) => frame(ctx => tiles.beginPenUp(ctx, view, halo)),
    tiles
  };
}

const ribbon = points => ({
  tool: 'brush', preset: 'sai_pen', size: 12, opacity: 1,
  smoothEdges: true, smoothing: 25, color: '#000000', points
});
const dab = points => ({
  tool: 'brush', preset: 'sai_airbrush', size: 12, opacity: 1,
  color: '#000000', points
});

function covers(rects, x, y) {
  return rects.some(r => r.x <= x && x < r.x + r.w && r.y <= y && y < r.y + r.h);
}
// Every sampled point of the stroke, in screen coords, inside the clip.
function assertCoversStroke(rects, points, zoom) {
  for (let i = 0; i < points.length; i += 7) {
    const p = points[i];
    assert.ok(covers(rects, p.x * zoom, p.y * zoom),
      `ink at ${p.x},${p.y} outside pen-up clip`);
  }
  const last = points[points.length - 1];
  assert.ok(covers(rects, last.x * zoom, last.y * zoom), 'tip outside clip');
}

// Feed points in presented batches, as a real gesture would.
function draw(present, stroke, batch = 40) {
  const all = stroke.points;
  stroke.points = [];
  for (let i = 0; i < all.length; i += batch) {
    stroke.points.push(...all.slice(i, i + batch));
    present(stroke);
  }
  stroke.points = all;
}

test('pen-up of a canvas diagonal clips sparse, not full canvas', () => {
  for (const zoom of [1, 0.55]) {
    const points = Array.from({ length: 400 }, (_, i) => ({
      x: 60 / zoom + i * (1800 / zoom) / 399,
      y: 60 / zoom + i * (960 / zoom) / 399,
      pressure: 0.6
    }));
    const stroke = ribbon(points);
    const { present, penUp } = presenter(zoom);
    draw(present, stroke);
    const up = penUp();
    // Bounding box of this stroke is the whole canvas: before the
    // sparse union this pen-up refused the clip and repainted 100%.
    assert.ok(up.partial, `zoom ${zoom}: pen-up fell back to full canvas`);
    assert.ok(up.pct < 65, `zoom ${zoom}: pen-up repainted ${up.pct.toFixed(1)}%`);
    assert.ok(up.rects.length > 1, 'staircase rows, not one rectangle');
    assertCoversStroke(up.rects, points, zoom);
    // Empty corners stay untouched.
    assert.ok(!covers(up.rects, 1900, 40), 'top-right corner repainted');
    assert.ok(!covers(up.rects, 20, 1040), 'bottom-left corner repainted');
  }
});

test('pen-up of an L stroke skips the empty quadrant', () => {
  const zoom = 1;
  const points = [
    ...Array.from({ length: 120 }, (_, i) => ({ x: 100, y: 80 + i * 7, pressure: 0.6 })),
    ...Array.from({ length: 240 }, (_, i) => ({ x: 100 + i * 7, y: 920, pressure: 0.6 }))
  ];
  const stroke = dab(points);
  const { present, penUp } = presenter(zoom);
  draw(present, stroke);
  const up = penUp();
  assert.ok(up.partial);
  assert.ok(up.pct < 65, `pen-up repainted ${up.pct.toFixed(1)}%`);
  assertCoversStroke(up.rects, points, zoom);
  assert.ok(!covers(up.rects, 1500, 200), 'empty quadrant repainted');
});

test('short stroke pen-up stays a small local clip', () => {
  const points = Array.from({ length: 30 }, (_, i) =>
    ({ x: 900 + i * 4, y: 500 + Math.sin(i / 5) * 20, pressure: 0.6 }));
  const stroke = ribbon(points);
  const { present, penUp } = presenter(0.55);
  draw(present, stroke, 10);
  const up = penUp();
  assert.ok(up.partial);
  assert.ok(up.pct < 8, `pen-up repainted ${up.pct.toFixed(1)}%`);
  assertCoversStroke(up.rects, points, 0.55);
});

test('dense scribble saturates the union and falls back to full paint', () => {
  const points = [];
  for (let row = 0; row < 12; row++)
    for (let i = 0; i <= 60; i++)
      points.push({
        x: 60 + (row % 2 ? 60 - i : i) * 30,
        y: 60 + row * 85,
        pressure: 0.6
      });
  const stroke = dab(points);
  const { present, penUp } = presenter(1);
  draw(present, stroke, 60);
  const up = penUp();
  assert.equal(up.partial, false, 'saturated union must not clip');
});

test('pen-up clip covers the stabilizer cursor tail', () => {
  const points = Array.from({ length: 60 }, (_, i) =>
    ({ x: 300 + i * 5, y: 400, pressure: 0.6 }));
  const stroke = ribbon(points);
  const { present, penUp } = presenter(1);
  draw(present, stroke, 20);
  present(stroke, { x: 700, y: 430 });
  const up = penUp();
  assert.ok(up.partial);
  assert.ok(covers(up.rects, 700, 430), 'cursor tail outside pen-up clip');
  assertCoversStroke(up.rects, points, 1);
});

test('replaced path keeps old and new ink in the pen-up union', () => {
  const points = Array.from({ length: 80 }, (_, i) =>
    ({ x: 200 + i * 6, y: 200, pressure: 0.6 }));
  const stroke = dab(points);
  const { present, penUp } = presenter(1);
  draw(present, stroke, 20);
  // Truncate and regrow elsewhere: old ink area must still repaint.
  points.length = 10;
  for (let i = 0; i < 60; i++) points.push({ x: 1200, y: 300 + i * 8, pressure: 0.6 });
  present(stroke);
  const up = penUp();
  assert.ok(up.partial);
  assert.ok(covers(up.rects, 650, 200), 'old ink outside pen-up clip');
  assert.ok(covers(up.rects, 1200, 750), 'new ink outside pen-up clip');
});

test('pen-up refuses on view change and after clear', () => {
  const points = Array.from({ length: 40 }, (_, i) =>
    ({ x: 400 + i * 5, y: 400, pressure: 0.6 }));
  const stroke = ribbon(points);
  const first = presenter(1);
  draw(first.present, stroke, 20);
  assert.equal(first.penUp('other-view').partial, false);
  const second = presenter(1);
  draw(second.present, stroke, 20);
  second.tiles.clear();
  assert.equal(second.penUp().partial, false);
});

test('sparse union accumulates across calls and saturates once', () => {
  const matrix = { a: 1, d: 1, e: 0, f: 0, b: 0, c: 0 };
  const runs = new SparseDirty();
  const stroke = { size: 112, points: [{ x: 100, y: 100 }, { x: 300, y: 140 }] };
  assert.equal(runs.accumulateStroke(stroke, null, matrix, CANVAS), true);
  const usedAfterFirst = runs.used;
  assert.ok(usedAfterFirst > 0);
  stroke.points.push({ x: 520, y: 320 });
  assert.equal(runs.accumulateStroke(stroke, null, matrix, CANVAS), true);
  assert.ok(runs.used > usedAfterFirst, 'union only grows');
  // Non-finite input invalidates instead of clipping garbage.
  assert.equal(runs.accumulateRect(
    { left: NaN, top: 0, right: 10, bottom: 10 }, 112, matrix, CANVAS), false);
  assert.equal(runs.saturated, true);
  assert.equal(runs.accumulateStroke(stroke, null, matrix, CANVAS), false);
  let clipped = false;
  assert.equal(runs.clipSparse(
    { canvas: CANVAS, resetTransform() {}, clip() { clipped = true; } }, CANVAS), false);
  assert.equal(clipped, false);
});

test('pen-up halo grows the clip past the ink instead of vetoing it', () => {
  const points = Array.from({ length: 20 }, (_, i) =>
    ({ x: 900 + i * 5, y: 500, pressure: 0.6 }));
  const plain = presenter(1);
  draw(plain.present, ribbon(points), 20);
  const plainUp = plain.penUp();
  assert.equal(plainUp.partial, true);
  assert.equal(covers(plainUp.rects, 960, 140), false, 'halo ring repainted without halo');
  const spatial = presenter(1);
  draw(spatial.present, ribbon(points), 20);
  const spatialUp = spatial.penUp('view', 120);
  assert.equal(spatialUp.partial, true);
  // 360 doc px above/below the ink: inside ink + pad + halo, so the
  // deferred spatial pass never paints outside the screen clip.
  assert.ok(covers(spatialUp.rects, 960, 140), 'halo ring above ink outside clip');
  assert.ok(covers(spatialUp.rects, 960, 860), 'halo ring below ink outside clip');
  assert.ok(spatialUp.pct > plainUp.pct, 'halo clip is larger than the plain clip');
});

test('pen-up coverage past the old 70% cliff still clips', () => {
  const points = [];
  let dir = 1;
  for (let y = 140; y <= 940; y += 300) {
    if (dir > 0) points.push({ x: 160, y }, { x: 1760, y });
    else points.push({ x: 1760, y }, { x: 160, y });
    dir *= -1;
  }
  const p = presenter(1);
  draw(p.present, ribbon(points), points.length);
  const up = p.penUp();
  assert.equal(up.partial, true, 'pen-up fell off the coverage cliff to a full paint');
  assert.ok(up.pct > 70 && up.pct < 100, `expected 70-100% clip, got ${up.pct}%`);
});

test('selected eraser releases only around the selection, effect halo and last guide', () => {
  const clipPolys=[[{x:600,y:390},{x:660,y:390},{x:660,y:500},{x:600,y:500}]];
  const points=[{x:120,y:420},{x:620,y:420},{x:750,y:420}];
  for(const inverted of [false,true]) {
    const stage=presenter(1);
    stage.present({...ribbon(points), tool:'eraser', clipPolys, clipInverted:inverted}, {x:810,y:420});
    const {rects}=stage.penUp('view',20);
    assert.ok(rects);
    assert.ok(covers(rects,580,370) && covers(rects,680,520),'selection and halo');
    assert.ok(covers(rects,810,420) && covers(rects,750,420),'stabilizer');
    assert.equal(covers(rects,120,420),inverted);
  }
});

test('dense pen-up staircase becomes one consistent screen and document rectangle',()=>{
  const runs=new SparseDirty();
  runs.addTiles(8,16,4,8,30,17);
  runs.addTiles(8,15,8,9,30,17);
  runs.addTiles(9,14,9,10,30,17);
  let screen;
  assert.ok(runs.clipSparse({resetTransform(){},clip(path){screen=path.rects}},CANVAS));
  assert.deepEqual(screen,[{x:512,y:256,w:512,h:384}]);
  const matrix={a:1,b:0,c:0,d:1,e:0,f:0};
  assert.deepEqual(runs.documentClip(matrix).rects,screen);
  assert.deepEqual(runs.documentRect(matrix,1920,1080),{x:512,y:256,width:512,height:384});
});
