const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LiveComposition } = require('../src/components/canvas/liveComposition.ts');

function stage(t, count = 1002, loseOnce = false) {
  const original = global.document;
  t.after(() => {
    if (original === undefined) delete global.document;
    else global.document = original;
  });
  const buffers = [];
  function context() {
    const canvas = { width: 32, height: 32, ids: [], addEventListener(_, fn) { this.restore = fn; } };
    return {
      canvas, isContextLost:()=>!!canvas.lost, save() {}, restore() {}, resetTransform() {},
      clearRect() { canvas.ids = []; },
      drawImage(source) { canvas.ids.push(...source.ids); }
    };
  }
  global.document = { createElement() {
    const ctx = context();
    buffers.push(ctx.canvas);
    ctx.canvas.getContext = () => ctx;
    return ctx.canvas;
  } };
  const composition = new LiveComposition();
  const target = context();
  const layers = Array.from({ length: count }, (_, id) => ({ id: String(id), type: 'drawing' }));
  function draw(index, revision = 1, stack = layers) {
    target.canvas.ids = [];
    const ranges = [];
    composition.draw(target, stack, stack[index].id, true, false, [revision], (ctx, start, end) => {
      ranges.push([start, end]);
      if (loseOnce && start === 0 && ctx !== target) {
        loseOnce = false;
        ctx.canvas.lost=true;
        return;
      }
      for (let i = start; i < end; i++) {
        ctx.canvas.ids.push(stack[i].id + (i === index ? '*' : ''));
      }
    }, false, target.canvas);
    assert.deepEqual(target.canvas.ids, stack.map((layer, i) => layer.id + (i === index ? '*' : '')));
    return ranges;
  }
  return { draw, buffers, layers, composition, target };
}

test('adjacent switch extends the lower band once and never reuses the old active preview', t => {
  const { draw } = stage(t);
  draw(1000);
  assert.deepEqual(draw(1001), [[1000, 1001], [1001, 1002]]);
  assert.deepEqual(draw(1001), [[1001, 1002]]);
  assert.deepEqual(draw(1000), [[992, 1000], [1000, 1002]]);
});

test('changed inputs and restored surfaces repaint the full prefix', t => {
  const { draw, buffers, layers } = stage(t, 10);
  draw(3);
  assert.deepEqual(draw(4, 2)[0], [0, 4]);
  buffers[0].restore();
  assert.deepEqual(draw(5, 2)[0], [0, 5]);
  const changed = layers.slice();
  changed[1] = { ...changed[1], id: 'replacement' };
  assert.deepEqual(draw(6, 2, changed)[0], [0, 6]);
});

test('an adjacent switch preserves the order of both bands', t => {
  const { draw } = stage(t, 10);
  draw(4);
  assert.deepEqual(draw(5), [[4, 5], [5, 6], [6, 10]]);
  assert.deepEqual(draw(4), [[0, 4], [4, 5], [5, 10]]);
});

test('native checkpoint limits reverse switches and drops stale pixels after edits', t => {
  const { draw, layers, buffers } = stage(t,1502);
  draw(1501);
  assert.deepEqual(draw(1500)[0], [1496,1500]);
  const changed = layers.slice();
  changed[8] = {...changed[8], id:'edited'};
  assert.deepEqual(draw(1499,1,changed)[0], [0,1496]);
  buffers.at(-2).restore();
  assert.deepEqual(draw(1498,2,changed)[0],[0,1488]);
});

test('context loss during checkpoint creation falls back without caching blank pixels', t => {
  const { draw, buffers } = stage(t,1502,true);
  draw(1501);
  buffers[0].lost=false;
  buffers[0].restore();
  draw(1500);
  draw(1499);
});

test('Navigator borrows only native bands of the exact stack and frame', t => {
  const {draw, layers, composition, target, buffers}=stage(t,7);
  const stack=[...layers].reverse();
  target.canvas.share={layers:stack,frame:1,ready:()=>true};
  draw(3);
  assert.equal(composition.borrow(stack,1,layers[0]).canvas,buffers[0]);
  assert.equal(composition.borrow(stack,1,layers[4]).canvas,buffers[1]);
  assert.equal(composition.borrow(stack,1,layers[3]),undefined);
  assert.equal(composition.borrow(stack,2,layers[0]),undefined);
  assert.equal(composition.borrow([...stack],1,layers[0]),undefined);
  buffers[0].lost=true;
  assert.equal(composition.borrow(stack,1,layers[0]),undefined);
  buffers[1].restore();
  assert.equal(composition.borrow(stack,1,layers[4]),undefined);
  composition.clear();
  assert.equal(composition.borrow(stack,1,layers[0]),undefined);
});

test('missing assets and onion passes cannot supply a shared band', t=>{
  const {draw,layers,composition,target}=stage(t,6);
  target.canvas.share={layers,frame:1,ready:l=>l!==layers[1]};
  draw(5);
  assert.equal(composition.borrow(layers,1,layers[0]),undefined);
  target.canvas.share.ready=()=>true;
  draw(5,2);
  assert.ok(composition.borrow(layers,1,layers[0]));
  delete target.canvas.share;
  draw(5,3);
  assert.equal(composition.borrow(layers,1,layers[0]),undefined);
});

test('forward jumps paint only the missing lower layers and rebuild the upper band', t => {
  const {draw, layers, target, composition} = stage(t, 533);
  target.canvas.share = {layers, frame:1, ready:()=>true};
  draw(500);
  assert.deepEqual(draw(520), [[500,512], [512,520], [520,521], [521,533]]);
  assert.equal(composition.borrow(layers,1,layers[0]).end, 520);
  assert.deepEqual(draw(532), [[520,528], [528,532], [532,533]]);
  assert.deepEqual(draw(532), [[532,533]]);
  assert.deepEqual(draw(531), [[528,531], [531,533]]);
});

test('forward jumps reject changed dependencies, restored buffers and non-flat stacks', t => {
  const {draw, buffers, layers} = stage(t, 30);
  draw(3);
  assert.equal(draw(7,2)[0][0], 0);
  buffers[0].restore();
  assert.equal(draw(12,2)[0][0], 0);
  const changed = layers.slice();
  changed[1] = {...changed[1], id:'edited'};
  assert.equal(draw(17,2,changed)[0][0], 0);
  for (const props of [{parentId:'2'}, {solo:true}, {clippingMask:true}]) {
    const stack = layers.slice();
    stack[8] = {...stack[8], ...props};
    draw(5,2,stack);
    assert.equal(draw(14,2,stack)[0][0], 0);
  }
});

test('Ctrl+E merge reuses the untouched side band despite the index shift', t => {
  const { draw, layers } = stage(t, 300);
  draw(150);
  assert.deepEqual(draw(150), [[150, 151]]);
  // Merge active 150 into the layer below: merged cel at 149, every index
  // above shifts down by one, upper band sequence is unchanged.
  const merged = { id: '149', type: 'drawing' };
  const next = [...layers.slice(0, 149), merged, ...layers.slice(151)];
  const ranges = draw(149, 1, next);
  const painted = ranges.reduce((sum, [start, end]) => sum + end - start, 0);
  assert.ok(painted <= 8, `merge repainted ${painted} layers: ${JSON.stringify(ranges)}`);
  assert.deepEqual(draw(149, 1, next), [[149, 150]]);
});

test('active image decode keeps native ink bands, all dependent layers still invalidate', t => {
  const h = require('./deferredHarness.cjs').harness();
  const { bandImageTick } = h.load('../src/components/stage/stageFeatures.ts', {
    '../../utils/cameraUtils': { getActiveCameraLayer: () => null },
    '../../utils/frameIndex': require('../src/utils/frameIndex.ts'),
    '../../utils/strokeAssets': require('../src/utils/strokeAssets.ts')
  });
  const { layers, draw, composition } = stage(t,14);
  t.after(() => composition.dispose());
  const image = { tool:'image', imageDataUrl:'imported' };
  layers.forEach((l,i)=>{l.frames={1:[i===6?image:{tool:'brush'}]};});
  const tick = (stack,n)=>bandImageTick(stack,'6',1,n);
  draw(6,tick(layers,1));
  assert.deepEqual(draw(6,tick(layers,2)),[[6,7]]);
  for(const extra of [{frames:{1:[image]}},{clippingMask:true},{maskLayerId:'6'}]){
    const stack = layers.slice();
    stack[2]={...stack[2],...extra};
    assert.equal(tick(stack,3),3);
  }
});
