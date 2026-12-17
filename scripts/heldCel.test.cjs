const { test } = require('node:test');
const assert = require('node:assert/strict');
const { materializeHeld, appendCel } = require('../src/store/heldCel.ts');
const { cachedLayer } = require('../src/utils/layerHistoryCache.ts');

test('a held drawing transfers its bitmap on first erase without sharing writable headers',t=>{
  const previous = global.document;
  global.document={createElement:()=>({getContext:()=>({clearRect(){},drawImage(){}})})};
  t.after(()=>{global.document=previous});
  const points=Object.freeze([{x:1,y:2}]);
  const original=Object.freeze([{id:'old',tool:'brush',points}]);
  const held=materializeHeld(original);
  assert.notEqual(held[0].id,'old');
  assert.equal(held[0].points,points);
  const erase={tool:'eraser',id:'e'};
  const next=appendCel(held,[erase]);
  const cache=new Map();
  const paints=[];
  const draw=(key,marks,tick=1)=>cachedLayer(cache,key,marks,3840,2160,tick,2,true,(_,st)=>paints.push(st.id));
  const source=draw('ink:1:base',original);
  assert.equal(draw('ink:2:base',next),source);
  assert.deepEqual(paints,['old','e']);
  assert.equal(cache.has('ink:1:base'),false);
  draw('ink:1:base',original);
  assert.deepEqual(paints,['old','e','old']);
  draw('ink:3:base',next,2);
  assert.deepEqual(paints.slice(-2),[held[0].id,'e']);
  assert.equal(original.length,1);
});

test('context restoration invalidates the current bitmap owner and checkpoints', t => {
  const previous = global.document;
  global.document = { createElement: () => Object.assign(new EventTarget(), {
    getContext: () => ({ clearRect() {}, drawImage() {} })
  }) };
  t.after(() => { global.document = previous; });
  const cache = new Map();
  const paints = [];
  const draw = (key, strokes) => cachedLayer(cache, key, strokes, 3840, 2160, 1, 4, true,
    (_, stroke) => paints.push(stroke.id));
  const original = [{ id: 'old', tool: 'brush' }];
  const held = appendCel(materializeHeld(original), [{ id: 'erase', tool: 'eraser' }]);
  const first = 'ink:1:base', second = 'ink:2:base';
  const source = draw(first, original);
  source.dispatchEvent(new Event('contextrestored'));
  assert.equal(cache.has(first), false);
  const rebuilt = draw(second, held);
  assert.deepEqual(paints, ['old', held[0].id, 'erase']);

  const third = 'ink:3:base';
  const next = appendCel(materializeHeld(held), [{ id: 'new', tool: 'brush' }]);
  assert.equal(draw(third, next), rebuilt);
  const other = draw(second, original);
  rebuilt.dispatchEvent(new Event('contextrestored'));
  assert.equal(cache.has(third), false);
  assert.equal(cache.get(second).canvas, other);
  paints.length = 0;
  draw(third, next);
  assert.deepEqual(paints, next.map(stroke => stroke.id));

  const many = Array.from({ length: 16 }, (_, id) => ({ id }));
  const base = draw(first, many);
  cache.get(first + ':history').canvas.dispatchEvent(new Event('contextrestored'));
  assert.equal(cache.has(first + ':history'), false);
  assert.equal(cache.get(first).canvas, base);
  base.dispatchEvent(new Event('contextrestored'));
  paints.length = 0;
  draw(first, many);
  assert.deepEqual(paints, many.map(stroke => stroke.id));
});
