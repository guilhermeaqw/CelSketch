// Deterministic performance bench. No Electron, no renderer: it bundles the
// real TileRuns and appendSamples with esbuild and drives them with fixed
// synthetic input, so runs are comparable across commits on one machine.
// Timings still depend on the machine; the input and the repaint areas do not.
//
// Usage: node scripts/bench-perf.cjs [--json]
const path = require('node:path');

global.Path2D = class {
  constructor() { this.rects = []; }
  rect(x, y, w, h) { this.rects.push({ x, y, w, h }); }
};

const bundle = require('esbuild').buildSync({
  stdin: {
    resolveDir: __dirname,
    contents: [
      "import { TileRuns } from '../src/tiles/tileRuns.ts';",
      "import { StageTiles } from '../src/tiles/stageTiles.ts';",
      "import { appendSamples } from '../src/components/canvas/pointerInput.ts';",
      "import { penUpStats, notePenUpFallback, noteAdoptionReplay } from '../src/tiles/paintStats.ts';",
      'export { TileRuns, StageTiles, appendSamples, penUpStats, notePenUpFallback, noteAdoptionReplay };'
    ].join('\n')
  },
  bundle: true, write: false, format: 'cjs', platform: 'node'
}).outputFiles[0].text;
const loaded = { exports: {} };
new Function('module', 'exports', bundle)(loaded, loaded.exports);
const { TileRuns, StageTiles, appendSamples, penUpStats, notePenUpFallback, noteAdoptionReplay } = loaded.exports;

const CANVAS = { width: 1920, height: 1080 };
const matrix = zoom => ({ a: zoom, d: zoom, e: 0, f: 0, b: 0, c: 0 });
const round = (value, digits = 3) => Number(value.toFixed(digits));
const median = values => [...values].sort((a, b) => a - b)[values.length >> 1];
const percentile = (values, p) =>
  [...values].sort((a, b) => a - b)[Math.min(values.length - 1,
    Math.floor(p * values.length))];

function clipAreaPx(runs) {
  let rects = [];
  runs.clip({ resetTransform() {}, clip(p) { rects = p.rects; } });
  return rects.reduce((sum, r) => sum + r.w * r.h, 0);
}

// 1. Repainted area for one short segment, per quadrant and zoom. The
// segment is fixed in screen pixels (40x20, brush size 12); only its
// position and the zoom change, so any area difference is clip policy.
function benchRepaint() {
  const positions = {
    topLeft: [480, 270], topRight: [1440, 270], center: [960, 540],
    bottomLeft: [480, 810], bottomRight: [1440, 810], corner: [1860, 1020]
  };
  const rows = [];
  for (const zoom of [0.25, 0.55, 1, 1.5, 2, 3]) {
    for (const [position, [cx, cy]] of Object.entries(positions)) {
      const stroke = {
        size: 12,
        points: [
          { x: (cx - 20) / zoom, y: (cy - 10) / zoom },
          { x: (cx + 20) / zoom, y: (cy + 10) / zoom }
        ]
      };
      const runs = new TileRuns(false);
      const partial = runs.include(stroke, null, matrix(zoom), CANVAS);
      const area = partial ? clipAreaPx(runs) : CANVAS.width * CANVAS.height;
      rows.push({
        zoom, position, partial,
        tiles: area / 4096,
        repaintPct: round(100 * area / (CANVAS.width * CANVAS.height), 2)
      });
    }
  }
  return rows;
}

// Fixed sample stream: a sine path in document coords, ~2.5 units apart.
function sampleStream(count) {
  return Array.from({ length: count }, (_, i) => ({
    x: i * 2.5,
    y: 500 + Math.sin(i * 0.01) * 220,
    pressure: 0.5 + 0.4 * Math.sin(i * 0.003)
  }));
}

// 2. appendSamples throughput, fed in coalesced batches of 8 like a pen.
function benchAppendSamples() {
  const samples = sampleStream(120000);
  const scenarios = [
    { smoothing: 0, zoom: 0.55 }, { smoothing: 50, zoom: 0.55 },
    { smoothing: 0, zoom: 2 }, { smoothing: 80, zoom: 2 }
  ];
  const run = ({ smoothing, zoom }) => {
    const points = [];
    let tip = null;
    const start = performance.now();
    for (let i = 0; i < samples.length; i += 8) {
      tip = appendSamples(points, samples.slice(i, i + 8), smoothing, tip, zoom);
    }
    return { ms: performance.now() - start, kept: points.length };
  };
  run(scenarios[0]); // warm up JIT and the refineSample trail cache shape
  return scenarios.map(scenario => {
    const runs = Array.from({ length: 5 }, () => run(scenario));
    const ms = median(runs.map(r => r.ms));
    return {
      ...scenario, samples: samples.length, keptPoints: runs[0].kept,
      medianMs: round(ms), nsPerSample: round(ms * 1e6 / samples.length, 1)
    };
  });
}

// Lissajous path in document coords at zoom 0.55, wandering most of the
// canvas like a long sketching stroke. Deterministic in the sample index.
function longStrokeSamples(count) {
  const cx = CANVAS.width / 2 / 0.55, cy = CANVAS.height / 2 / 0.55;
  return Array.from({ length: count }, (_, i) => ({
    x: cx + Math.sin(i * 0.004) * 1500,
    y: cy + Math.sin(i * 0.0063 + 1.3) * 800,
    pressure: 0.6
  }));
}

const BUCKETS = [[0, 1000], [1000, 2000], [2000, 5000],
  [5000, 10000], [10000, 15000], [15000, Infinity]];

// 3. One continuous 20k-point stroke, 10 samples per frame, wandering most
// of the canvas at 55% zoom. Three presentation clips over the same input:
// cumulative TileRuns (ribbon strokes the append painter cannot take),
// append-only TileRuns (dab brushes) and the real StageTiles segment clip
// (ribbon brushes: new segment plus old tail). A refused clip counts as a
// full-canvas repaint for that frame.
function bucketize(frames) {
  return BUCKETS.map(([from, to]) => {
    const inBucket = frames.filter(f => f.points > from && f.points <= to);
    if (!inBucket.length) return null;
    const times = inBucket.map(f => f.ms);
    return {
      points: `${from}-${to === Infinity ? '20k' : to}`,
      frames: inBucket.length,
      avgMs: round(times.reduce((s, v) => s + v, 0) / times.length),
      p95Ms: round(percentile(times, 0.95)),
      maxMs: round(Math.max(...times)),
      avgRepaintPct: round(
        inBucket.reduce((s, f) => s + f.repaintPct, 0) / inBucket.length, 2),
      fullFrames: inBucket.filter(f => !f.partial).length
    };
  }).filter(Boolean);
}

function benchLongStroke(appendOnly) {
  const zoom = 0.55, smoothing = 25, perFrame = 10;
  const samples = longStrokeSamples(24000);
  const points = [];
  const stroke = { size: 12, points };
  let tip = null, runs = new TileRuns(appendOnly);
  const frames = [];
  for (let i = 0; i < samples.length && points.length < 20000; i += perFrame) {
    const start = performance.now();
    tip = appendSamples(points, samples.slice(i, i + perFrame),
      smoothing, tip, zoom);
    const partial = runs.include(stroke, null, matrix(zoom), CANVAS);
    const area = partial ? clipAreaPx(runs) : CANVAS.width * CANVAS.height;
    if (!partial) runs = new TileRuns(appendOnly);
    frames.push({
      points: points.length, ms: performance.now() - start, partial,
      repaintPct: 100 * area / (CANVAS.width * CANVAS.height)
    });
  }
  return { appendOnly, totalPoints: points.length,
    totalFrames: frames.length, buckets: bucketize(frames) };
}

function benchLongRibbonSegment() {
  const zoom = 0.55, smoothing = 25, perFrame = 10;
  const samples = longStrokeSamples(24000);
  const points = [];
  const stroke = {
    tool: 'brush', preset: 'sai_pen', size: 12, opacity: 1,
    smoothEdges: true, smoothing, color: '#000000', points
  };
  const tiles = new StageTiles();
  const view = matrix(zoom);
  let tip = null;
  const frames = [];
  for (let i = 0; i < samples.length && points.length < 20000; i += perFrame) {
    const start = performance.now();
    tip = appendSamples(points, samples.slice(i, i + perFrame),
      smoothing, tip, zoom);
    let area = CANVAS.width * CANVAS.height, partial = false;
    const ctx = {
      canvas: CANVAS, resetTransform() {},
      clip(path) {
        area = path.rects.reduce((sum, r) => sum + r.w * r.h, 0);
        partial = true;
      }
    };
    const finish = tiles.begin(ctx, stroke, null, 'bench', view);
    if (finish) finish(view);
    frames.push({
      points: points.length, ms: performance.now() - start, partial,
      repaintPct: 100 * area / (CANVAS.width * CANVAS.height)
    });
  }
  return { appendOnly: 'ribbon-segment', totalPoints: points.length,
    totalFrames: frames.length, buckets: bucketize(frames) };
}

// Pen-up outcome: local clip vs full recompose, with the refusal reason
// the instrumentation records in the activity log / F9 monitor.
function benchPenUp() {
  const scenario = viewAfter => {
    const tiles = new StageTiles();
    const view = matrix(0.55);
    const stroke = {
      tool: 'brush', preset: 'sai_pen', size: 12, opacity: 1,
      smoothEdges: true, smoothing: 25, color: '#000000',
      points: [
        { x: 100, y: 100, pressure: 0.5 }, { x: 140, y: 120, pressure: 0.5 },
        { x: 180, y: 110, pressure: 0.5 }
      ]
    };
    const mkCtx = () => {
      let area = null;
      return {
        ctx: { canvas: CANVAS, resetTransform() {},
          clip(path) { area = path.rects.reduce((sum, r) => sum + r.w * r.h, 0); } },
        area: () => area
      };
    };
    const live = mkCtx();
    const finish = tiles.begin(live.ctx, stroke, null, 'bench', view);
    if (finish) finish(view);
    const up = mkCtx();
    const done = tiles.beginPenUp(up.ctx, viewAfter);
    if (!done) notePenUpFallback(tiles.penUpRefusal || 'sem-clip');
    return { local: !!done, refusal: tiles.penUpRefusal || null,
      repaintPct: up.area() == null ? 100
        : round(100 * up.area() / (CANVAS.width * CANVAS.height), 2) };
  };
  const noStroke = new StageTiles();
  const refused = noStroke.beginPenUp(
    { canvas: CANVAS, resetTransform() {}, clip() {} }, 'bench');
  if (!refused) notePenUpFallback(noStroke.penUpRefusal || 'sem-clip');
  noteAdoptionReplay('sem-oferta');
  return {
    sameView: scenario('bench'),
    viewChanged: scenario('other'),
    noStroke: { local: !!refused, refusal: noStroke.penUpRefusal || null },
    stats: { ...penUpStats }
  };
}

const report = {
  canvas: CANVAS, node: process.version,
  repaint: benchRepaint(),
  appendSamples: benchAppendSamples(),
  longStroke: [benchLongStroke(false), benchLongStroke(true), benchLongRibbonSegment()],
  penUp: benchPenUp()
};

if (!process.argv.includes('--json')) {
  console.log(`Canvas ${CANVAS.width}x${CANVAS.height}, node ${process.version}`);
  console.log('\nRepaint area per frame (40x20px segment, brush 12):');
  console.table(report.repaint);
  console.log('appendSamples (120k samples, batches of 8, median of 5):');
  console.table(report.appendSamples);
  for (const stroke of report.longStroke) {
    console.log(`Long stroke, appendOnly=${stroke.appendOnly}: ` +
      `${stroke.totalPoints} points in ${stroke.totalFrames} frames ` +
      '(appendSamples + include + clip per frame)');
    console.table(stroke.buckets);
  }
  console.log('\nPen-up (local clip vs full recompose + refusal reason):');
  console.table(report.penUp);
  console.log('\nJSON:');
}
console.log(JSON.stringify(report, null, 2));
