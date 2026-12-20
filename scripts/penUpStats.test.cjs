const { test } = require('node:test');
const assert = require('node:assert/strict');

// One bundle so every module shares the same penUpStats instance.
const code = require('esbuild').buildSync({
  stdin: {
    resolveDir: __dirname,
    contents: [
      "import { penUpStats, notePenUpLocal, notePenUpFallback, noteAdoptionReplayOnce } from '../src/tiles/paintStats.ts';",
      "import { StageTiles } from '../src/tiles/stageTiles.ts';",
      "import { cachedLayer, offerLiveAdoption, pendingLiveAdoption } from '../src/utils/layerHistoryCache.ts';",
      "import { finalizeLiveAdoption } from '../src/components/stage/finalizeLiveAdoption.ts';",
      'export { penUpStats, notePenUpLocal, notePenUpFallback, noteAdoptionReplayOnce,',
      '  StageTiles, cachedLayer, offerLiveAdoption, pendingLiveAdoption, finalizeLiveAdoption };'
    ].join('\n')
  },
  bundle: true, write: false, format: 'cjs', platform: 'node'
}).outputFiles[0].text;
global.Path2D = class {
  constructor() { this.rects = []; }
  rect(x, y, w, h) { this.rects.push({ x, y, w, h }); }
};
global.Image = class {};
const logs = [];
global.window = { harmonyAPI: { logEvent: name => logs.push(name) } };

const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const {
  penUpStats, notePenUpLocal, notePenUpFallback, noteAdoptionReplayOnce,
  StageTiles, cachedLayer, offerLiveAdoption, pendingLiveAdoption, finalizeLiveAdoption
} = mod.exports;

function canvasStub(width = 800, height = 600) {
  const ctx = {
    canvas: null, clearRect() {}, drawImage() {}, save() {}, restore() {},
    resetTransform() {}, clip() {}, isContextLost: () => false
  };
  const canvas = Object.assign(new EventTarget(), {
    width, height, getContext: () => ctx
  });
  ctx.canvas = canvas;
  return canvas;
}
global.document = { createElement: () => canvasStub(0, 0) };

const snapshot = () => ({
  local: penUpStats.local, fallback: penUpStats.fallback,
  adopted: penUpStats.adopted, replay: penUpStats.replay,
  reasons: { ...penUpStats.reasons }, logs: logs.length
});
const reasonDelta = (before, reason) =>
  (penUpStats.reasons[reason] ?? 0) - (before.reasons[reason] ?? 0);

test('counters record reasons and emit activity-log-safe event names', () => {
  const before = snapshot();
  notePenUpLocal();
  notePenUpFallback('pilha-nao-local');
  const token = {};
  noteAdoptionReplayOnce(token, 'imagem-mudou');
  noteAdoptionReplayOnce(token, 'imagem-mudou');
  assert.equal(penUpStats.local - before.local, 1);
  assert.equal(penUpStats.fallback - before.fallback, 1);
  assert.equal(penUpStats.replay - before.replay, 1);
  assert.equal(reasonDelta(before, 'penup:pilha-nao-local'), 1);
  assert.equal(reasonDelta(before, 'adoption:imagem-mudou'), 1);
  assert.equal(penUpStats.lastReason, 'adoption:imagem-mudou');
  for (const name of logs.slice(before.logs)) {
    assert.match(name, /^[a-zA-Z:_-]{1,64}$/);
  }
  assert.deepEqual(logs.slice(before.logs),
    ['penup:pilha-nao-local', 'adoption:imagem-mudou']);
});

function tilesWithStroke(points) {
  const tiles = new StageTiles();
  const canvas = canvasStub(1920, 1080);
  const view = { a: 0.55, d: 0.55, e: 0, f: 0, b: 0, c: 0 };
  const stroke = {
    tool: 'brush', preset: 'sai_pen', size: 12, opacity: 1,
    smoothEdges: true, smoothing: 25, color: '#000000', points
  };
  const finish = tiles.begin(canvas.getContext('2d'), stroke, null, 'bench', view);
  assert.ok(finish, 'live frame recorded');
  finish(view);
  return { tiles, canvas };
}
const penPoints = [
  { x: 100, y: 100, pressure: 0.5 }, { x: 140, y: 120, pressure: 0.5 },
  { x: 180, y: 110, pressure: 0.5 }
];

test('beginPenUp names its refusal and clears it on a local clip', () => {
  const fresh = new StageTiles();
  assert.equal(fresh.beginPenUp(canvasStub(1920, 1080).getContext('2d'), 'bench'), undefined);
  assert.equal(fresh.penUpRefusal, 'sem-footprint');

  const same = tilesWithStroke(penPoints);
  assert.ok(same.tiles.beginPenUp(same.canvas.getContext('2d'), 'bench'));
  assert.equal(same.tiles.penUpRefusal, '');

  const moved = tilesWithStroke(penPoints);
  assert.equal(moved.tiles.beginPenUp(moved.canvas.getContext('2d'), 'other'), undefined);
  assert.equal(moved.tiles.penUpRefusal, 'view-mudou');

  const swapped = tilesWithStroke(penPoints);
  assert.equal(
    swapped.tiles.beginPenUp(canvasStub(1920, 1080).getContext('2d'), 'bench'), undefined);
  assert.equal(swapped.tiles.penUpRefusal, 'canvas-trocado');

  const offscreen = tilesWithStroke([
    { x: 9000, y: 9000, pressure: 0.5 }, { x: 9100, y: 9050, pressure: 0.5 }
  ]);
  assert.equal(
    offscreen.tiles.beginPenUp(offscreen.canvas.getContext('2d'), 'bench'), undefined);
  assert.equal(offscreen.tiles.penUpRefusal, 'clip-recusado');
});

function offer(cache, patch = {}) {
  const adoption = {
    key: 'ink:1:base', strokeId: 's1', baseCount: 0,
    canvas: canvasStub(800, 600), width: 800, height: 600,
    imgTick: 1, ready: true, swap() {}, ...patch
  };
  offerLiveAdoption(cache, adoption);
  return adoption;
}
const stroke = id => ({ id, tool: 'brush', points: [{ x: 1, y: 2 }] });

test('cachedLayer counts adoption, refusal once, and stale offers', () => {
  const paints = [];
  const paint = (_, s) => paints.push(s.id);

  let before = snapshot();
  const cache = new Map();
  const adoption = offer(cache);
  const taken = cachedLayer(cache, 'ink:1:base', [stroke('s1')], 800, 600, 1, 4, true, paint);
  assert.equal(taken, adoption.canvas);
  assert.deepEqual(paints, []);
  assert.equal(penUpStats.adopted - before.adopted, 1);
  assert.equal(penUpStats.replay - before.replay, 0);

  before = snapshot();
  const refusedCache = new Map();
  offer(refusedCache, { imgTick: 99 });
  const marks = [stroke('s1')];
  cachedLayer(refusedCache, 'ink:1:base', marks, 800, 600, 1, 4, true, paint);
  // A later paint of the same cel rechecks the still-pending offer;
  // the reason must not be counted (or logged) twice for one stroke.
  cachedLayer(refusedCache, 'ink:1:base', [...marks], 800, 600, 1, 4, true, paint);
  assert.equal(penUpStats.replay - before.replay, 1);
  assert.equal(reasonDelta(before, 'adoption:imagem-mudou'), 1);
  assert.ok(pendingLiveAdoption(refusedCache), 'refused offer stays pending as before');

  before = snapshot();
  const staleCache = new Map();
  offer(staleCache, { ready: false });
  cachedLayer(staleCache, 'ink:1:base', [stroke('other')], 800, 600, 1, 4, true, paint);
  assert.equal(reasonDelta(before, 'adoption:oferta-obsoleta'), 1);
  assert.equal(pendingLiveAdoption(staleCache), undefined);

  before = snapshot();
  const differentCache = new Map();
  offer(differentCache);
  cachedLayer(differentCache, 'ink:1:base', [stroke('other')], 800, 600, 1, 4, true, paint);
  assert.equal(penUpStats.replay - before.replay, 1);
  assert.equal(reasonDelta(before, 'adoption:traco-diferente'), 1);
});

test('finalizeLiveAdoption records sem-oferta and drop reasons', () => {
  const surfaces = (cache, candidate, layerBuffer) => ({
    layerBitmapCacheRef: { current: cache },
    liveStrokeCanvasRef: { current: null },
    liveDabStateRef: { current: null },
    liveAdoptionRef: { current: candidate },
    layerBufferRef: { current: layerBuffer },
    imageTick: 1
  });
  const noShift = { current: null };

  let before = snapshot();
  finalizeLiveAdoption(surfaces(new Map(), null, null), noShift, false,
    { id: 'a', tool: 'brush', points: penPoints });
  assert.equal(reasonDelta(before, 'adoption:sem-oferta'), 1);

  before = snapshot();
  finalizeLiveAdoption(surfaces(new Map(), null, null), noShift, false,
    { id: 'b', tool: 'shape', points: penPoints });
  assert.equal(penUpStats.replay - before.replay, 0);

  before = snapshot();
  const cache = new Map();
  const buffer = canvasStub(800, 600);
  offer(cache, { ready: false, canvas: buffer });
  const candidate = {
    kind: 'dab', strokeId: 's1', cacheKey: 'ink:1:base', baseCount: 0,
    pointsLength: 3, alphaLock: false, eco: false, width: 800, height: 600
  };
  finalizeLiveAdoption(surfaces(cache, candidate, buffer), { current: {} }, false,
    { id: 's1', tool: 'brush', points: penPoints });
  assert.equal(reasonDelta(before, 'adoption:linha-shift'), 1);
  assert.equal(pendingLiveAdoption(cache), undefined);
});
