const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cachedLayer, offerLiveAdoption } = require('../src/utils/layerHistoryCache.ts');

// Fake surfaces whose `ids` are the pixels: paint appends a stroke id, a
// All checkpoint strokes lie at (100,100). A regional copy restores
// their ids only if it covers that pixel.
// That makes checkpoint ownership and replay counts exact without Electron.
function fixture(t, capacity = 8) {
  const previous = global.document;
  t.after(() => { global.document = previous; });
  const stats = { paints: [], copies: 0 };
  const canvas = (width = 0, height = 0) => {
    const surface = { width, height, ids: [], addEventListener() {} };
    const ctx = {
      canvas: surface, isContextLost: () => !!surface.lost,
      clearRect(x,y,w,h) {
        if (x<=100 && y<=100 && x+w>100 && y+h>100) surface.ids = [];
        else if (x<=3000 && x+w>3000) surface.ids = surface.ids.filter(id=>id!=='far');
      },
      drawImage(source, ...args) {
        stats.copies++;
        if (args.length === 8) {
          const [x,y,w,h,dx,dy,dw,dh] = args;
          assert.deepEqual([dx,dy,dw,dh],[x,y,w,h]);
          if (x>100 || y>100 || x+w<=100 || y+h<=100) return;
        }
        surface.ids = [...source.ids];
      }
    };
    surface.getContext = () => ctx;
    return surface;
  };
  global.document = { createElement: () => canvas() };
  const cache = new Map();
  const key = 'a:1:base';
  const paint = (ctx, stroke) => { stats.paints.push(stroke.id); ctx.canvas.ids.push(stroke.id); };
  const draw = (strokes, allowCheckpoint = true) =>
    cachedLayer(cache, key, strokes, 3840, 2160, 0, capacity, allowCheckpoint, paint);
  // One pen-up adoption: the live buffer already holds base + draft ids.
  const adopt = (prev, strokes, allowCheckpoint = true) => {
    const live = canvas(3840, 2160);
    live.ids = strokes.map(s => s.id);
    let replacement;
    stats.paints = []; stats.copies = 0;
    offerLiveAdoption(cache, {
      key, strokeId: strokes.at(-1).id, baseCount: prev.length,
      baseLastPoints: prev.at(-1)?.points, canvas: live,
      width: 3840, height: 2160, imgTick: 0, ready: true,
      swap: surface => { replacement = surface; }
    });
    const out = draw(strokes, allowCheckpoint);
    assert.equal(out, live, 'adoption taken');
    assert.deepEqual(stats.paints, [], 'no replay on pen-up');
    assert.equal(stats.copies, 0, 'no full-canvas copy on pen-up');
    return replacement;
  };
  return { cache, key, stats, draw, adopt, canvas };
}

const stroke = (id, x = 100) => ({ id, tool: 'brush', preset: 'sai_pen', size: 6, points: [{ x, y: 100 }] });
const series = n => Array.from({ length: n }, (_, i) => stroke('s' + i));

test('adopted strokes renew the checkpoint: replay tail stays bounded', t => {
  const { cache, key, stats, draw, adopt } = fixture(t);
  let strokes = series(20);
  draw(strokes); // cold render seeds a checkpoint 8 strokes back
  assert.equal(cache.get(key + ':history').strokesRef.length, 12);
  let maxTail = 0;
  for (let n = 20; n < 120; n++) {
    const prev = strokes;
    strokes = [...strokes, stroke('s' + n)];
    const retired = cache.get(key + ':history').canvas;
    const previousBase = cache.get(key).canvas;
    const replacement = adopt(prev, strokes);
    const checkpoint = cache.get(key + ':history');
    maxTail = Math.max(maxTail, strokes.length - checkpoint.strokesRef.length);
    assert.deepEqual(checkpoint.canvas.ids, checkpoint.strokesRef.map(s => s.id),
      'checkpoint pixels are exactly its stroke prefix');
    assert.deepEqual(cache.get(key).canvas.ids, strokes.map(s => s.id));
    assert.equal(cache.size, 2, 'retained surfaces stay flat');
    if (strokes.length - checkpoint.strokesRef.length === 1) {
      assert.equal(checkpoint.canvas, previousBase, 'previous base promoted, zero copy');
      assert.equal(replacement, retired, 'retired checkpoint becomes the live buffer');
    }
  }
  assert.ok(maxTail <= 17, `tail bounded, saw ${maxTail}`);
  // Undo one stroke replays only the short tail, not every adopted stroke.
  stats.paints = []; stats.copies = 0;
  const undone = strokes.slice(0, -1);
  const out = draw(undone);
  assert.ok(stats.paints.length <= 16, `undo replayed ${stats.paints.length} strokes`);
  assert.deepEqual(out.ids, undone.map(s => s.id), 'undo pixels exact');
  // Redo appends only the restored stroke.
  stats.paints = [];
  assert.deepEqual(draw(strokes).ids, strokes.map(s => s.id));
  assert.deepEqual(stats.paints, ['s119']);
});

test('renewal re-enables regional undo for a distant removed stroke', t => {
  const { stats, draw, adopt } = fixture(t);
  let strokes = series(20);
  draw(strokes);
  for (let n = 20; n < 60; n++) {
    const prev = strokes;
    strokes = [...strokes, stroke('s' + n)];
    adopt(prev, strokes);
  }
  const prev = strokes;
  strokes = [...strokes, stroke('far', 3000)];
  adopt(prev, strokes);
  stats.paints = []; stats.copies = 0;
  assert.deepEqual(draw(prev).ids,prev.map(s=>s.id));
  assert.deepEqual(stats.paints, []);
  assert.equal(stats.copies, 1);
});

test('first checkpoint is promoted once the base reaches eight strokes', t => {
  const { cache, key, draw, adopt } = fixture(t);
  let strokes = series(8);
  draw(strokes);
  assert.equal(cache.has(key + ':history'), false, 'cold render of 8 seeds nothing');
  const prev = strokes;
  strokes = [...strokes, stroke('s8')];
  const previousBase = cache.get(key).canvas;
  adopt(prev, strokes);
  const checkpoint = cache.get(key + ':history');
  assert.equal(checkpoint.canvas, previousBase);
  assert.deepEqual(checkpoint.canvas.ids, prev.map(s => s.id));
  assert.equal(cache.size, 2);
});

test('small cels, non-active cels and a full cache keep the old behavior', t => {
  { // baseCount < 8: no checkpoint surface retained for a tiny cel
    const { cache, key, draw, adopt } = fixture(t);
    let strokes = series(5);
    draw(strokes);
    const prev = strokes;
    strokes = [...strokes, stroke('s5')];
    adopt(prev, strokes);
    assert.equal(cache.has(key + ':history'), false);
  }
  { // allowCheckpoint false: stale checkpoint kept, never promoted
    const { cache, key, draw, adopt } = fixture(t);
    let strokes = series(20);
    draw(strokes);
    for (let n = 20; n < 40; n++) {
      const prev = strokes;
      strokes = [...strokes, stroke('s' + n)];
      adopt(prev, strokes, false);
    }
    assert.equal(cache.get(key + ':history').strokesRef.length, 12);
  }
  { // capacity full of other bases, no checkpoint to recycle: no promotion,
    // adoption still taken and the cache stays within capacity
    const { cache, key, draw, adopt } = fixture(t, 2);
    let strokes = series(8);
    draw(strokes);
    cache.set('other:1:base', { canvas: { width: 3840, height: 2160, ids: [], getContext: () => ({ isContextLost: () => false }) },
      strokesRef: [], width: 3840, height: 2160, imgTick: 0 });
    const prev = strokes;
    strokes = [...strokes, stroke('s8')];
    adopt(prev, strokes);
    assert.equal(cache.has(key + ':history'), false);
    assert.ok(cache.size <= 2);
    assert.deepEqual(cache.get(key).canvas.ids, strokes.map(s => s.id));
  }
});

test('a stale base bitmap is never promoted over a usable checkpoint', t => {
  const { cache, key, draw, adopt } = fixture(t);
  let strokes = series(20);
  draw(strokes);
  for (let n = 20; n < 37; n++) { // tail reaches 17, next adoption would renew
    const prev = strokes;
    strokes = [...strokes, stroke('s' + n)];
    adopt(prev, strokes);
  }
  const checkpoint = cache.get(key + ':history');
  // Corrupt the base entry identity: same length, different stroke objects.
  const base = cache.get(key);
  cache.set(key, { ...base, strokesRef: base.strokesRef.map(s => ({ ...s })) });
  const prev = strokes;
  strokes = [...strokes, stroke('s37')];
  adopt(prev, strokes);
  assert.equal(cache.get(key + ':history'), checkpoint, 'usable checkpoint kept');
  assert.deepEqual(cache.get(key).canvas.ids, strokes.map(s => s.id));
});
