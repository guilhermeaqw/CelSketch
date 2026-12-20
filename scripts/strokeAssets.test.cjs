const {test} = require('node:test');
const assert = require('node:assert/strict');
const {cachedLayer} = require('../src/utils/layerHistoryCache.ts');

test('image loads retain identical ink but refresh imported media and stamp tips', t => {
  const previous = global.document;
  t.after(() => { global.document = previous; });
  global.document = {createElement: () => ({getContext: () => ({clearRect(){},drawImage(){}})})};
  const cache = new Map();
  const ink = [{tool:'brush',preset:'sai_pen'}, {tool:'eraser'}];
  const sources = [
    {tool:'image',imageDataUrl:'data:'},
    {tool:'brush',pressureMapping:{stamp:{frames:['a']}}},
    {tool:'brush',preset:'csp_line'}, {tool:'brush',preset:'csp_sketch'}
  ];
  const stack = [ink, ...sources.map(s => [s])];
  const replay = epoch => {
    const calls = [];
    stack.forEach((marks,i) => cachedLayer(cache,String(i),marks,64,64,epoch,8,false,
      (_, stroke) => calls.push(stroke)));
    return calls;
  };
  assert.deepEqual(replay(0),stack.flat());
  assert.deepEqual(replay(1),sources);
  assert.deepEqual(replay(1),[]);
  stack[0] = [{tool:'pencil'}];
  assert.deepEqual(replay(2),stack.flat());
});
