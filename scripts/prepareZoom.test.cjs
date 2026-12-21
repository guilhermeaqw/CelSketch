const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./deferredHarness.cjs');

const key = 'ink:1:base:new';
function fixture() {
  const h = harness();
  const strokes = [{ tool: 'brush', preset: 'air_soft', size: 5,
    points: [{ x: 0, y: 0 }, { x: 10000, y: 0 }] }];
  const state = { currentFrame: 1, rotation: 0, canvasWidth: 12000, canvasHeight: 600,
    layers: [{ id: 'ink', type: 'drawing', frames: { 1: strokes } }] };
  const ctx = { save(){}, restore(){}, setTransform() {}, translate() {}, rotate() {}, scale() {},
    getTransform: () => ({}), resetTransform() {} };
  const out = { getContext: () => ctx };
  const protectedEntries = [
    ['ink:1:base:undo', { checkpoint: true, canvas: {} }],
    ['ink:1:base', { canvas: {} }],
    ['other:1:base:old', { canvas: {} }]
  ];
  const cache = new Map(protectedEntries);
  const latest = { current: { scene: { graphics: { scale: 1 } }, surfaces: {
    imageTick: 7, layerBitmapCacheRef: { current: cache },
    containerRectRef: { current: { width: 800, height: 600 } }
  } } };
  const deferredAirbrush = new WeakMap();
  const run = { current: true, done: 0, growth: 0, slices: 0, allocations: 0 };
  const { prepareZoom } = h.load('../src/components/stage/prepareZoom.ts', {
    '../../store/useHarmonyStore': { useHarmonyStore: { getState: () => ({ ...state }) } },
    '../../utils/layerResolver': { isLayerEffectivelyVisible: () => true,
      getEffectiveCelSourceFrame: () => 1, getInterpolatedLayerTransform: () => ({}) },
    '../../utils/bitmapBudget': { layerCacheCapacity: () => 5 },
    '../../utils/layerHistoryCache': { createBitmapCanvas() { run.allocations++; return out; } },
    '../../utils/layerBitmapGovernor': { nextBitmapAccessTick: () => 42,
      noteCacheGrowth() { run.growth++; } },
    '../../utils/renderQuality': { globalEcoMode: false },
    '../../utils/strokeAssets': h.load('../src/utils/strokeAssets.ts'),
    '../../utils/softAirbrush': { deferredAirbrush },
    './pageProjection': h.load('../src/components/stage/pageProjection.ts'),
    '../canvas/infiniteView': { viewportLayer: () => ({
      key: ':new',
      offscreenBlocks: () => run.skip,
      paintCommitted(context) {
        deferredAirbrush.get(context).push(() => {
          h.advance(5);
          return ++run.slices === 2;
        });
      }
    }) }
  });
  function start() {
    prepareZoom(latest, { getContext:()=>ctx, width: 800, height: 600 }, { zoom: .5, panX: 0, panY: 0 },
      () => run.done++, () => run.current);
  }
  return { ...h, start, run, cache, protectedEntries, out, strokes, latest, state };
}

test('prepareZoom recycles only the same cel viewport and publishes after all slices', () => {
  const f = fixture();
  f.cache.set('ink:1:base:old', { canvas: f.out });
  f.cache.set('ink:2:base:old', { canvas: {} });
  const retained = [...f.protectedEntries, ['ink:2:base:old', f.cache.get('ink:2:base:old')]];
  f.start();
  assert.equal(f.run.allocations, 0);
  assert.equal(f.run.slices, 1);
  assert.deepEqual([...f.cache], retained);
  f.flushFrames();
  assert.equal(f.run.slices, 2);
  assert.deepEqual([...f.cache], retained);
  f.flushFrames();
  const entry = f.cache.get(key);
  assert.equal(entry.canvas, f.out);
  assert.equal(entry.strokesRef, f.strokes);
  assert.deepEqual([entry.width, entry.height, entry.imgTick, entry.lastUse, entry.costly],
    [800, 600, 7, 42, true]);
  assert.equal(f.run.growth, 1);
  assert.equal(f.run.done, 0);
  f.flushFrames();
  assert.equal(f.run.done, 1);
});

test('prepareZoom skips a full cache without a recyclable viewport', () => {
  const f = fixture();
  f.cache.set('ink:2:base:old', {});
  f.cache.set('other:2:base:old', {});
  const before = [...f.cache];
  f.start();
  assert.deepEqual([...f.cache], before);
  assert.equal(f.run.allocations, 0);
  assert.equal(f.run.done, 1);
  assert.equal(f.frames.size, 0);
});

for (const [reason, interrupt] of Object.entries({
  'superseded target': f => { f.run.current = false; },
  'changed layers': f => { f.state.layers = [...f.state.layers]; },
  'changed frame': f => { f.state.currentFrame++; },
  'changed images': f => { f.latest.current.surfaces = { ...f.latest.current.surfaces, imageTick: 8 }; },
  'competing bitmap': f => f.cache.set(key, { canvas: { width: 800 } }),
  'capacity reached': f => f.cache.set('other:2:base:a', {}).set('other:3:base:b', {})
})) {
  test('prepareZoom discards partial work on ' + reason, () => {
    const f = fixture();
    f.start();
    assert.equal(f.run.slices, 1);
    assert.equal(f.run.done, 0);
    assert.deepEqual([...f.cache], f.protectedEntries);
    interrupt(f);
    const before = [...f.cache];
    f.flushFrames();
    assert.deepEqual([...f.cache], before);
    assert.deepEqual([f.out.width, f.out.height], [0, 0]);
    assert.equal(f.run.slices, 1);
    assert.equal(f.run.growth, 0);
    assert.equal(f.run.done, 1);
    assert.equal(f.frames.size, 0);
  });
}

test('zoom retains an image-independent bitmap across unrelated image updates',()=>{
  const f=fixture();
  const hit={strokesRef:f.strokes,canvas:f.out,width:800,height:600,imgTick:6};
  Object.assign(f.out,{width:800,height:600});
  f.cache.set(key,hit);
  f.start();
  assert.equal(f.run.done,1);
  assert.equal(f.run.slices,0);
  assert.equal(f.frames.size,0);
  assert.equal(f.cache.get(key),hit);
  assert.equal(hit.imgTick,7);
});

test('exact zoom hit survives but a stale image-dependent bitmap regenerates',()=>{
  const f=fixture();
  f.strokes.push({tool:'image',points:[]});
  const hit={strokesRef:f.strokes,canvas:f.out,width:800,height:600,imgTick:7};
  Object.assign(f.out,{width:800,height:600});
  f.cache.set(key,hit);
  f.start();
  assert.equal(f.run.done,1);
  assert.equal(f.run.slices,0);
  assert.equal(f.cache.get(key),hit);
  hit.imgTick=6;
  f.start();
  assert.equal(f.run.slices,1);
  assert.equal(f.cache.has(key),false);
});

test('zoom skips offscreen ranges before scheduling airbrush work',()=>{
  const f=fixture();
  f.run.skip=i=>i===0?1:0;
  f.start();
  f.flushFrames();
  assert.equal(f.run.slices,0);
  assert.equal(f.cache.get(key).strokesRef,f.strokes);
  assert.equal(f.run.done,1);
});
test('zoom reuses the cost of an unchanged airbrush stroke after a new stroke',()=>{
  const f=fixture();
  let reads=0;
  f.strokes[0].points[1]={get x(){reads++;return 10000},y:0};
  f.run.skip=()=>1;
  f.start();
  f.flushFrames();
  assert.ok(reads>0);
  reads=0;
  f.state.layers[0].frames[1]=f.strokes.concat({tool:'pencil',size:2,points:[]});
  f.start();
  f.flushFrames();
  assert.equal(reads,0);
  assert.equal(f.run.done,2);
});
