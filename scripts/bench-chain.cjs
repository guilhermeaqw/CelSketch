// node scripts/bench-chain.cjs
// Long continuous stroke, 20000 points, 4 new points per frame.
// Baseline models the CPU work the current live path repeats per frame on
// the whole stroke: bounds scan (eligibility strokeBounds), ribbon point
// validation (variableRibbon paintLivePath), and the prefix slice copies
// (kuroPreview). Canvas raster/fill is excluded on both sides; the repaint
// area comparison below covers that part arithmetically.
// Chain side: StrokeChain.sync + takeDirty, O(new points + mutable window).
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');

const original = require.extensions['.ts'];
require.extensions['.ts'] = (mod, file) => {
  const source = readFileSync(file, 'utf8');
  mod._compile(transformSync(source, { loader: 'ts', format: 'cjs' }).code, file);
};
const { StrokeChain } = require('../src/tiles/strokeChain.ts');
if (original) require.extensions['.ts'] = original;
else delete require.extensions['.ts'];

const TOTAL = 20000;
const PER_FRAME = 4;
const PAD = 26; // brush radius + antialias margin, size ~40

// Wandering stroke inside a 1920x1080 document, like scribbling coverage.
function makePoints(total) {
  const points = [];
  let x = 960, y = 540, angle = 0;
  for (let i = 0; i < total; i++) {
    angle += Math.sin(i / 37) * 0.11 + Math.sin(i / 211) * 0.05;
    x += Math.cos(angle) * 3;
    y += Math.sin(angle) * 3;
    if (x < 60 || x > 1860) { angle = Math.PI - angle; x = Math.max(60, Math.min(1860, x)); }
    if (y < 60 || y > 1020) { angle = -angle; y = Math.max(60, Math.min(1020, y)); }
    points.push({ x, y, pressure: 0.5 + Math.sin(i / 23) * 0.4 });
  }
  return points;
}

let sink = 0;
function baselineFrame(points) {
  // eligibility.strokeBounds: scan every point.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  // variableRibbon.paintLivePath: validate every point and radius.
  let acc = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    acc += p.x + p.y + Math.fround(20 * (p.pressure ?? 1));
  }
  // kuroPreview: prefix slice copies (samples, controls, points).
  const a = points.slice(0, points.length - 8);
  const b = points.slice(0, points.length - 8).concat(points.slice(points.length - 8));
  const c = points.slice(0, points.length - 4);
  sink += acc + (maxX - minX) * (maxY - minY) + a.length + b.length + c.length;
}

function runBaseline(all) {
  const points = [];
  const tailTimes = [];
  let area = 0;
  for (let end = PER_FRAME; end <= all.length; end += PER_FRAME) {
    for (let i = points.length; i < end; i++) points.push(all[i]);
    const t0 = process.hrtime.bigint();
    baselineFrame(points);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (end > all.length - 2000) tailTimes.push(ms);
    if (end === all.length) {
      // draftRestore / fractional-zoom TileRuns repaint the stroke bbox.
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of points) {
        minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
      }
      const w = Math.ceil((maxX + PAD) / 128) * 128 - Math.floor((minX - PAD) / 128) * 128;
      const h = Math.ceil((maxY + PAD) / 128) * 128 - Math.floor((minY - PAD) / 128) * 128;
      area = w * h;
    }
  }
  return { tailTimes, area };
}

function runChain(all) {
  const chain = new StrokeChain(256, 64);
  const points = [];
  const tailTimes = [];
  let dirtyArea = 0;
  let dirtyFrames = 0;
  for (let end = PER_FRAME; end <= all.length; end += PER_FRAME) {
    for (let i = points.length; i < end; i++) points.push(all[i]);
    const t0 = process.hrtime.bigint();
    const { sealedLinks } = chain.sync(points);
    if (sealedLinks.length) chain.evictSealed(64 * 1024);
    const dirty = chain.takeDirty(PAD, 64);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (end > all.length - 2000) {
      tailTimes.push(ms);
      if (dirty) { dirtyArea += dirty.width * dirty.height; dirtyFrames++; }
    }
  }
  return { tailTimes, dirtyArea: dirtyArea / Math.max(1, dirtyFrames), stats: chain.stats() };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
function percentile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}

const all = makePoints(TOTAL);
runBaseline(all.slice(0, 2000)); // warmup
runChain(all.slice(0, 2000));

const baseRuns = [];
const chainRuns = [];
for (let r = 0; r < 5; r++) {
  baseRuns.push(runBaseline(all));
  chainRuns.push(runChain(all));
}
const baseTail = baseRuns.flatMap(r => r.tailTimes);
const chainTail = chainRuns.flatMap(r => r.tailTimes);
const baseArea = baseRuns[0].area;
const chainArea = median(chainRuns.map(r => r.dirtyArea));
const stats = chainRuns[0].stats;

// Short-stroke overhead check: 200 points total.
const short = makePoints(200);
const t0 = process.hrtime.bigint();
for (let r = 0; r < 200; r++) runBaseline(short);
const shortBase = Number(process.hrtime.bigint() - t0) / 1e6 / 200;
const t1 = process.hrtime.bigint();
for (let r = 0; r < 200; r++) runChain(short);
const shortChain = Number(process.hrtime.bigint() - t1) / 1e6 / 200;

console.log(JSON.stringify({
  points: TOTAL,
  pointsPerFrame: PER_FRAME,
  tailFramesMeasured: baseTail.length,
  baselineMsPerFrameTail: { p50: +median(baseTail).toFixed(4), p95: +percentile(baseTail, 0.95).toFixed(4) },
  chainMsPerFrameTail: { p50: +median(chainTail).toFixed(4), p95: +percentile(chainTail, 0.95).toFixed(4) },
  cpuSpeedupTail: +(median(baseTail) / Math.max(median(chainTail), 1e-9)).toFixed(1),
  repaintAreaPxPerFrameTail: { baselineStrokeBbox: baseArea, chainDirty: Math.round(chainArea) },
  repaintAreaRatio: +(baseArea / chainArea).toFixed(1),
  shortStroke200TotalMs: { baseline: +shortBase.toFixed(3), chain: +shortChain.toFixed(3) },
  chainStats: stats,
  sink: Math.round(sink),
}, null, 2));
