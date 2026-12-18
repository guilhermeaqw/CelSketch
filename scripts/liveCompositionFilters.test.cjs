const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { buildSync } = require('esbuild');
const { LiveComposition } = require('../src/components/canvas/liveComposition.ts');

function context() {
  return {
    canvas: { width: 32, height: 32, addEventListener() {} },
    save() {}, restore() {}, drawImage() {}, resetTransform() {}, clearRect() {},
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
