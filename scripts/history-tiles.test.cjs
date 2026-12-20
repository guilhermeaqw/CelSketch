const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cachedLayer } = require('../src/utils/layerHistoryCache.ts');

const pen = x => ({ tool: 'brush', preset: 'sai_pen', size: 6, points: [{ x, y: 40 }] });

function fixture(t, key = 'a:1:base') {
  const previous = global.document;
  t.after(() => { global.document = previous; });
  const calls = [];
  global.document = { createElement: () => ({ getContext: () => ({
    clearRect: (...args) => calls.push(args),
    drawImage: (_, ...args) => calls.push(args)
  }) }) };
  const cache = new Map();
  return (marks, tick = 0) => {
    calls.length = 0;
    cachedLayer(cache, key, marks, 600, 512, tick, 3, true, (_, s) => calls.push(s));
    return calls;
  };
}

test('undo copies only edge tiles from checkpoint and redo paints only the tail', t => {
  const draw = fixture(t);
  const base = Array.from({length: 15}, () => pen(30));
  const last = { ...pen(512), tool: 'eraser', preset: undefined };
  const full = [...base, last];
  draw(full);
  const rect = [384, 0, 216, 128];
  assert.deepEqual(draw(base), [rect, [...rect, ...rect]]);
  assert.deepEqual(draw(full), [last]);
  assert.deepEqual(draw(base), [rect, [...rect, ...rect]]);
});

test('batched undo clears both tiles and redo paints both marks', t => {
  const draw = fixture(t);
  const base = [pen(400)];
  const removed = [pen(180), pen(30)];
  const full = [...base, ...removed];
  draw(full);
  assert.deepEqual(draw(base), [[0, 0, 256, 128]]);
  assert.deepEqual(draw(full), removed);
});

test('batched undo replays if the second removed mark overlaps or lacks bounds', t => {
  const draw = fixture(t);
  const base = [pen(400)];
  for (const last of [pen(400), { tool: 'image' }]) {
    draw([...base, pen(30), last]);
    assert.deepEqual(draw(base), last.tool === 'image' ? [[0, 0, 600, 512], ...base] : [[0,0,128,128],[384,0,128,128], ...base]);
  }
});

test('undo without checkpoint clears only the removed tile', t => {
  const draw = fixture(t);
  const base = [pen(300)];
  draw([...base, pen(20)]);
  assert.deepEqual(draw(base), [[0, 0, 128, 128]]);
});

test('overlap replays locally while unknown bounds, branch, image change and viewport force full replay', t => {
  const base = [pen(30)];
  for (const [last, next, tick, key] of [
    [pen(70), base], [{tool:'image'}, base], [pen(300), [pen(30)]],
    [pen(300), base, 1], [pen(300), base, 0, 'a:1:base:view']
  ]) {
    const draw = fixture(t, key);
    draw([...base, last]);
    assert.deepEqual(draw(next, tick), [last.points?.[0].x === 70 ? [0,0,128,128] : [0,0,600,512], ...next]);
  }
});

test('undo leaves the retained middle tile alone between distant strokes', t => {
  const draw = fixture(t);
  const base = [pen(300)];
  draw([...base, pen(30), pen(550)]);
  assert.deepEqual(draw(base), [[0,0,128,128], [512,0,88,128]]);
});

test('lowering the bitmap budget on a hit releases checkpoints before protected layers', t => {
  fixture(t);
  const cache = new Map();
  const marks = Array.from({length:16},()=>pen(30));
  let paints = 0;
  const get = (key, capacity) => cachedLayer(cache,key,marks,3840,2160,0,capacity,
    key==='a:1:base',()=>paints++,'b:1:base');
  const a = get('a:1:base',4);
  const checkpoint = cache.get('a:1:base:history').canvas;
  const b = get('b:1:base',4);
  const c = get('c:1:base',4);
  const before = paints;
  assert.equal(get('a:1:base',3),a);
  assert.equal(checkpoint.width,0);
  assert.equal(cache.size,3);
  assert.equal(get('a:1:base',2),a);
  assert.equal(c.width,0);
  assert.equal(b.width,3840);
  assert.equal(cache.size,2);
  assert.equal(paints,before);
});
