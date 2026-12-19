const { test } = require('node:test');
const assert = require('node:assert/strict');

// Minimal Path2D stand-in: TileRuns only builds rects, and the tests read
// them back to measure the repainted screen area.
global.Path2D = class {
  constructor() { this.rects = []; }
  rect(x, y, w, h) { this.rects.push({ x, y, w, h }); }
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
  // Anchored on 64px tile edges near the segment, not expanded to (0, 0).
  assert.equal(rect.x % 64, 0);
  assert.equal(rect.y % 64, 0);
  assert.ok(rect.x > CANVAS.width / 2 && rect.y > CANVAS.height / 2,
    `rect anchored at ${rect.x},${rect.y}`);
  assert.ok(rect.x <= 1840 && rect.y <= 1010, 'rect covers the segment start');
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

test('fractional zoom repaint area does not depend on the quadrant', () => {
  for (const zoom of [0.25, 0.55, 1.5]) {
    const areas = [[480, 270], [1440, 270], [480, 810], [1440, 810]]
      .map(([cx, cy]) => {
        const stroke = segment(cx, cy, zoom);
        const runs = new TileRuns(false);
        assert.equal(runs.include(stroke, null, matrix(zoom), CANVAS), true);
        assertRowsCover(runs, stroke, zoom);
        return areaPx(clipRects(runs));
      });
    assert.deepEqual(areas, [areas[0], areas[0], areas[0], areas[0]],
      `zoom ${zoom}: ${areas}`);
    assert.ok(areas[0] < 0.02 * CANVAS.width * CANVAS.height);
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
  assert.ok(rows[0][0] > 0 && rows[0][1].left > 0, 'not anchored at origin');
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
  assert.ok(runs.used >= TOTAL_TILES * 0.7);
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
  assert.ok(pct < 5, `repainted ${pct.toFixed(2)}% after 30 frames`);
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
  assert.ok(rect.x > 0 && rect.y > 0, 'projection not expanded to origin');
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
