const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { buildSync } = require('esbuild');
const { LiveComposition } = require('../src/components/canvas/liveComposition.ts');

function context() {
  return {
    canvas: { width: 32, height: 32, addEventListener() {} },
    save() {}, restore() {}, drawImage() {}, resetTransform() {}, setTransform() {}, clearRect() {},
    translate() {}, rotate() {}, scale() {}
  };
}

test('live composition reuses the active index until selection, order or cache changes', t => {
  const previous = global.document;
  t.after(() => {
    if (previous === undefined) delete global.document;
    else global.document = previous;
  });
  global.document = { createElement: () => ({ getContext: context }) };
  const composition = new LiveComposition();
  const target = context();
  let searches = 0;
  function stack(ids) {
    const layers = ids.map(id => ({ id, type: 'drawing' }));
    layers.findIndex = function (predicate) {
      searches++;
      return Array.prototype.findIndex.call(this, predicate);
    };
    layers.slice = () => assert.fail('isolated composition should not copy the prefix');
    return layers;
  }
  function draw(layers, id) {
    const direct = [];
    composition.draw(target, layers, id, true, false, [], (ctx, from, end) => {
      if (ctx === target) {
        for (let i = from; i < end; i++) direct.push(layers[i].id);
      }
    }, true, target.canvas);
    return direct;
  }

  const layers = stack(['a', 'b', 'c', 'd']);
  assert.deepEqual(draw(layers, 'd'), ['d']);
  assert.deepEqual(draw(layers, 'd'), ['d']);
  assert.equal(searches, 1);
  assert.deepEqual(draw(layers, 'a'), ['a']);
  const reordered = stack(['b', 'c', 'd', 'a']);
  assert.deepEqual(draw(reordered, 'a'), ['a']);
  assert.equal(searches, 3);
  composition.clear();
  assert.deepEqual(draw(reordered, 'a'), ['a']);
  assert.equal(searches, 4);
  const masked = stack(['b', 'c', 'd', 'a']);
  masked[1].maskLayerId = 'a';
  assert.deepEqual(draw(masked, 'a'), ['b', 'c', 'd', 'a']);
  const staticMask = stack(['b','c','d','a']);
  staticMask[1].maskLayerId = 'b';
  assert.deepEqual(draw(staticMask, 'a'), ['a']);
  assert.deepEqual(draw(staticMask, 'a'), ['a']);
  assert.deepEqual(draw(masked, 'missing'), ['b', 'c', 'd', 'a']);
});

test('layer presentation preserves inherited filters and orders blur, glow and shadow', () => {
  const bundle = buildSync({
    entryPoints: [require.resolve('../src/components/stage/layerPresentation.ts')],
    bundle: true, platform: 'node', write: false
  });
  const sandbox = { module: { exports: {} }, Image: class {} };
  runInNewContext(bundle.outputFiles[0].text, sandbox);
  const { layerPresentation } = sandbox.module.exports;
  const present = layerPresentation({ layers: [], currentFrame: 1 }, {}, {}, 32, 32, {}, null, false);
  const shadow = 'drop-shadow(6px 6px 8px rgba(0,0,0,0.45))';
  const glow = 'drop-shadow(0 0 5px red)';
  for (const [effects, expected] of [
    [undefined, 'contrast(2)'],
    [{ blur: 0, glow: 0 }, 'contrast(2)'],
    [{ dropShadow: true }, shadow],
    [{ glow: 5, glowColor: 'red' }, glow],
    [{ blur: 3, glow: 5, glowColor: 'red', dropShadow: true }, 'blur(3px) ' + glow + ' ' + shadow]
  ]) {
    const ctx = context();
    ctx.filter = 'contrast(2)';
    const seen = [];
    ctx.drawImage = () => seen.push(ctx.filter);
    const transform = { opacity: 1, x: 0, y: 0, rotation: 0, scale: 1 };
    present(ctx, { effects }, [], ctx.canvas, transform, 'source-over', false, true);
    assert.deepEqual(seen, [expected]);
  }
});

test('isolated stack preserves only the backdrop outside a toggled folder', t => {
  const old = global.document;
  global.document = { createElement: () => ({ getContext: context }) };
  const composition = new LiveComposition();
  t.after(() => { composition.dispose(); global.document = old; });
  const target = { ...context(), getTransform: () => ({}) };
  const base = { id:'base', type:'drawing', parentId:'nested' };
  const nested = { id:'nested', type:'folder', parentId:'original' };
  const original = { id:'original', type:'folder', visible:true };
  const active = { id:'active', type:'drawing' };
  const copy = { id:'copy', type:'folder', visible:false };
  const stack = [base,nested,original,active,{ ...base,id:'other',parentId:'copy' },copy,
    { id:'post',type:'drawing',adjustment:true,postProcess:{enabled:true} }];
  const draw = (layers,tick=1) => {
    const painted = [];
    composition.draw(target,layers,'active',true,false,[tick],(_,a,b)=>{
      for(let i=a;i<b;i++) painted.push(layers[i].id);
    },true);
    return painted;
  };
  assert.ok(draw(stack).includes('base'));
  const visible = stack.with(5,{...copy,visible:true});
  const painted = draw(visible);
  assert.ok(!painted.includes('base') && painted.includes('other') && painted.includes('post'));
  assert.ok(draw(stack,2).includes('base'));
  assert.ok(draw(stack.with(2,{...original,visible:false}),2).includes('base'));
  const masked = stack.with(0,{...base,maskLayerId:'other'});
  draw(masked);
  assert.ok(draw(masked.with(5,visible[5])).includes('base'));
});
