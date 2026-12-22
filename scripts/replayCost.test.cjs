const {test} = require('node:test');
const assert = require('node:assert/strict');
const {cachedLayer} = require('../src/utils/layerHistoryCache.ts');

test('sequential redraw retains slow cels when all layers have multiple strokes', t => {
  const prev = global.document;
  global.document = {createElement:()=>({getContext:()=>({clearRect(){},drawImage(){}})})};
  t.after(()=>{global.document=prev});
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const cache=new Map();
  const costs=[1,40,1,70,1,2,1,1];
  const layers=costs.map(()=>[{},{}]);
  const draw=()=>layers.forEach((strokes,i)=>{
    cachedLayer(cache,String(i),strokes,2184,1920,0,3,false,()=>{now+=costs[i]});
    assert.ok(cache.size<=3);
  });
  draw();
  now=0;
  draw();
  assert.equal(now,14);
  layers[3]=[{},{}];
  now=0;
  draw();
  assert.equal(now,154);
});
