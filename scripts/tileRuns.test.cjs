const { test } = require('node:test');
const assert = require('node:assert/strict');

// Minimal Path2D stand-in: TileRuns only builds rects, and the tests read
// them back to measure the repainted screen area.
global.Path2D = class {
  constructor() { this.rects = []; this.polys = []; }
  rect(x, y, w, h) { this.rects.push({ x, y, w, h }); }
  moveTo(x, y) { this.polys.push([[x, y]]); }
  lineTo(x, y) { this.polys[this.polys.length - 1].push([x, y]); }
  closePath() {}
};
const { TileRuns } = require('../src/tiles/tileRuns.ts');

const CANVAS = { width: 1920, height: 1080 };
const TOTAL_TILES = Math.ceil(CANVAS.width / 64) * Math.ceil(CANVAS.height / 64);

// A short segment centred on a screen point, expressed in document coords.
function segment(cx, cy, zoom, size = 12) {
  return {
    size,
    points: [
      { x: (cx - 20) / zoom, y: (cy - 10) / zoom },
      { x: (cx + 20) / zoom, y: (cy + 10) / zoom }
    ]
  };
}
const matrix = zoom => ({ a: zoom, d: zoom, e: 0, f: 0, b: 0, c: 0 });

function clipRects(runs) {
  let rects;
  runs.clip({ resetTransform() {}, clip(path) { rects = path.rects; } });
  return rects;
}
const areaPx = rects => rects.reduce((sum, r) => sum + r.w * r.h, 0);

// Every sampled screen point of the segment must fall inside some row tile.
function assertRowsCover(runs, stroke, zoom) {
  const p = stroke.points[0], q = stroke.points[stroke.points.length - 1];
  for (let i = 0; i <= 40; i++) {
    const x = (p.x + (q.x - p.x) * i / 40) * zoom;
    const y = (p.y + (q.y - p.y) * i / 40) * zoom;
    const row = runs.rows.get(Math.floor(y / 64));
    assert.ok(row, `no row for screen y=${y}`);
    assert.ok(row.left * 64 <= x && x < row.right * 64,
      `screen x=${x} outside row [${row.left * 64}, ${row.right * 64})`);
  }
}

test('bottom-right corner at zoom 0.55 repaints a small anchored rect', () => {
  const zoom = 0.55;
  const stroke = segment(1860, 1020, zoom);
  const runs = new TileRuns(false);
  assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), true);
  assertRowsCover(runs, stroke, zoom);

  const rects = clipRects(runs);
  assert.equal(rects.length, 1);
  const [rect] = rects;
  // Left edge anchored at the nearest tile boundary, not the origin:
  // a corner segment repaints its own tiles, not a band across the screen.
  assert.equal(rect.x % 64, 0);
  assert.ok(rect.x > CANVAS.width / 2, `rect anchored at ${rect.x},${rect.y}`);
  assert.equal(rect.y % 64, 0);
  assert.ok(rect.y > CANVAS.height / 2,
    `rect anchored at ${rect.x},${rect.y}`);
  assert.ok(rect.y <= 1010, 'rect covers the segment start');
  assert.ok(rect.x + rect.w >= 1880 && rect.y + rect.h >= 1030,
    'rect covers the segment end');
  const pct = 100 * areaPx(rects) / (CANVAS.width * CANVAS.height);
  assert.ok(pct < 2, `repainted ${pct.toFixed(2)}% of the canvas`);
  // used must agree with the rows paintStats will count.
  const counted = [...runs.rows.values()]
    .reduce((sum, row) => sum + row.right - row.left, 0);
  assert.equal(runs.used, counted);
  assert.equal(runs.used, rect.w / 64 * (rect.h / 64));
});

test('fractional zoom repaint stays a local band in every quadrant', () => {
  for (const zoom of [0.25, 0.55, 1.5]) {
    const areas = [[480, 270], [1440, 270], [480, 810], [1440, 810]]
      .map(([cx, cy]) => {
        const stroke = segment(cx, cy, zoom);
        const runs = new TileRuns(false);
        assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), true);
        assertRowsCover(runs, stroke, zoom);
        return areaPx(clipRects(runs));
      });
    for (const area of areas)
      assert.ok(area < 0.15 * CANVAS.width * CANVAS.height,
        `zoom ${zoom}: ${areas}`);
  }
});

test('fractional zoom fills one contiguous rectangle of rows', () => {
  const zoom = 0.55;
  const stroke = {
    size: 8,
    points: [{ x: 2400, y: 1200 }, { x: 2900, y: 1600 }, { x: 3300, y: 1500 }]
  };
  const runs = new TileRuns(false);
  assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), true);
  const rows = [...runs.rows.entries()].sort((a, b) => a[0] - b[0]);
  assert.ok(rows.length > 1);
  rows.forEach(([y, row], i) => {
    if (i) assert.equal(y, rows[i - 1][0] + 1, 'rows are contiguous');
    assert.deepEqual(row, rows[0][1], 'every row spans the same columns');
  });
  assert.ok(rows[0][0] > 0 && rows[0][1].left > 0, 'tile anchored, rows local');
  assert.equal(clipRects(runs).length, 1);
});

test('coverage at or past 70% still falls back to a full pass', () => {
  const zoom = 0.55;
  const stroke = {
    size: 12,
    points: [{ x: 0, y: 0 }, { x: CANVAS.width / zoom, y: CANVAS.height / zoom }]
  };
  const runs = new TileRuns(false);
  assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), false);
  // Rows reset on refusal so the next frame can clip again.
  assert.equal(runs.used, 0);
});

test('growing stroke in the corner stays partial and keeps old coverage', () => {
  const zoom = 0.55;
  const stroke = { size: 12, points: [{ x: 3300, y: 1800 }] };
  const runs = new TileRuns(false);
  let previous = new Map();
  for (let frame = 0; frame < 30; frame++) {
    stroke.points.push({ x: 3300 + frame * 4, y: 1800 + frame * 2 });
    assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), true,
      `frame ${frame}`);
    for (const [y, row] of previous) {
      const now = runs.rows.get(y);
      assert.ok(now && now.left <= row.left && now.right >= row.right,
        `frame ${frame} lost coverage on row ${y}`);
    }
    previous = new Map([...runs.rows].map(([y, row]) => [y, { ...row }]));
  }
  const pct = 100 * areaPx(clipRects(runs)) / (CANVAS.width * CANVAS.height);
  assert.ok(pct < 25, `repainted ${pct.toFixed(2)}% after 30 frames`);
});

test('appendOnly runs also stay local at fractional zoom', () => {
  const zoom = 0.55;
  const stroke = segment(1860, 1020, zoom);
  const runs = new TileRuns(true);
  assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), true);
  stroke.points.push({ x: 1900 / zoom, y: 1040 / zoom });
  assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), true);
  const pct = 100 * areaPx(clipRects(runs)) / (CANVAS.width * CANVAS.height);
  assert.ok(pct < 2, `repainted ${pct.toFixed(2)}% of the canvas`);
});

test('documentClip projects the local rows, not the whole document', () => {
  const zoom = 0.55;
  const stroke = segment(1860, 1020, zoom);
  const runs = new TileRuns(false);
  assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), true);
  const rects = runs.documentClip(matrix(zoom)).rects;
  assert.equal(rects.length, 1);
  const [rect] = rects;
  for (const point of stroke.points) {
    assert.ok(rect.x <= point.x && point.x <= rect.x + rect.w);
    assert.ok(rect.y <= point.y && point.y <= rect.y + rect.h);
  }
  assert.ok(rect.x > 0 && rect.y > 0, 'projection local on both axes');
});

test('integer zoom keeps the staircase rows and covers the segment', () => {
  const stroke = {
    size: 4,
    points: Array.from({ length: 15 }, (_, i) =>
      ({ x: 1400 + i * 25, y: 700 + i * 21 }))
  };
  const runs = new TileRuns(false);
  assert.equal(runs.include(stroke, null, matrix(1), CANVAS), true);
  assertRowsCover(runs, stroke, 1);
  const lefts = new Set([...runs.rows.values()].map(row => row.left));
  assert.ok(lefts.size > 1, 'rows follow the diagonal instead of one rect');
  const pct = 100 * areaPx(clipRects(runs)) / (CANVAS.width * CANVAS.height);
  assert.ok(pct < 10, `repainted ${pct.toFixed(2)}% of the canvas`);
});

test('includeRect clips one segment rect and rebuilds rows every frame', () => {
  const zoom = 0.55;
  const runs = new TileRuns(true);
  // Bottom-right segment: left anchored at the nearest tile, rows local.
  const rect = { left: 3300, top: 1800, right: 3400, bottom: 1860 };
  assert.equal(runs.includeRect(rect, 12, matrix(zoom), CANVAS), true);
  const [anchored] = clipRects(runs);
  assert.equal(anchored.x % 64, 0);
  assert.ok(anchored.x > CANVAS.width / 2);
  assert.ok(anchored.y > CANVAS.height / 2);
  assert.ok(anchored.x + anchored.w >= rect.right * zoom);
  const counted = [...runs.rows.values()]
    .reduce((sum, row) => sum + row.right - row.left, 0);
  assert.equal(runs.used, counted);
  // Next segment elsewhere replaces the rows instead of accumulating.
  assert.equal(runs.includeRect(
    { left: 100, top: 100, right: 180, bottom: 140 }, 12, matrix(zoom), CANVAS), true);
  const [moved] = clipRects(runs);
  assert.ok(moved.y + moved.h < CANVAS.height / 2, 'old rows are gone');
  // A rect covering most of the canvas refuses, as does a non-finite one.
  assert.equal(runs.includeRect(
    { left: 0, top: 0, right: CANVAS.width / zoom, bottom: CANVAS.height / zoom },
    12, matrix(zoom), CANVAS), false);
  assert.equal(runs.includeRect(
    { left: NaN, top: 0, right: 10, bottom: 10 }, 12, matrix(zoom), CANVAS), false);
  // Integer zoom keeps the rect local on both axes.
  assert.equal(runs.includeRect(
    { left: 1500, top: 800, right: 1580, bottom: 850 }, 12, matrix(1), CANVAS), true);
  const [local] = clipRects(runs);
  assert.ok(local.x > CANVAS.width / 2 && local.y > CANVAS.height / 2);
});

test('cumulative runs recover after a refused clip instead of staying full', () => {
  const runs = new TileRuns(false);
  const points = [];
  let refused = 0;
  for (let i = 0; i < 60; i++) {
    points.push({ x: 100 + (i % 10) * 180, y: 100 + Math.floor(i / 10) * 160, pressure: .7 });
    if (!runs.include({ size: 30, points }, null, matrix(1), CANVAS)) refused++;
  }
  assert.ok(refused >= 1 && refused <= 3, `refused ${refused} of 60 frames`);
  let recovered = 0;
  for (let i = 0; i < 10; i++) {
    points.push({ x: 500 + i * 5, y: 500, pressure: .7 });
    if (runs.include({ size: 30, points }, null, matrix(1), CANVAS)) recovered++;
  }
  assert.equal(recovered, 10);
});

test('rotated/flipped view clips to the segment instead of full canvas', () => {
  const canvas = { width: 2000, height: 2000 };
  for (const deg of [15, 30, 45, 90, 180, -30]) {
    const r = deg * Math.PI / 180, z = 0.5;
    const m = { a: z*Math.cos(r), b: z*Math.sin(r), c: -z*Math.sin(r), d: z*Math.cos(r), e: 1000, f: 1000 };
    const stroke = { size: 30, points: [{x:-40,y:0},{x:0,y:5},{x:40,y:0}] };
    const runs = new TileRuns(true);
    assert.equal(runs.include(stroke, null, m, canvas), true, deg + 'deg refused');
    const area = areaPx(clipRects(runs));
    assert.ok(area < canvas.width * canvas.height * 0.05, deg + 'deg clip ' + area);
    // Every transformed segment point lies inside the clip rows.
    for (const p of stroke.points) {
      const sx = m.a*p.x + m.c*p.y + m.e, sy = m.b*p.x + m.d*p.y + m.f;
      const row = runs.rows.get(Math.floor(sy/64));
      assert.ok(row && row.left*64 <= sx && sx < row.right*64, deg + 'deg point outside');
    }
    const rect = runs.documentRect(m, 2000, 2000);
    assert.ok(rect && rect.width < 600 && rect.height < 600, deg + 'deg docRect');
    assert.ok(runs.documentClip(m).polys.length > 0, deg + 'deg docClip');
  }
});
