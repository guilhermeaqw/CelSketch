const { test } = require('node:test');
const assert = require('node:assert/strict');
const { transformSync } = require('esbuild');
const { readFileSync } = require('node:fs');

function load(name, deps = {}) {
  const source = readFileSync(require.resolve('../src/utils/' + name + '.ts'), 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  const mod = { exports: {} };
  const document = { createElement: () => ({
    getContext: () => deps.ctx,
    toDataURL: () => 'data:image/png;base64,test'
  }) };
  new Function('module', 'require', 'document', 'Image', code)(
    mod, id => deps[id] ?? (id.startsWith('./') ? load(id.slice(2).replace(/\.ts$/, ''), deps) : {}), document, class { complete = false }
  );
  return mod.exports;
}

test('Liquify paints the crop immediately, including into the next gesture, then switches to PNG', () => {
  const cache = load('layerResolver');
  const deps = { './layerResolver': cache };
  const { paintImageStroke } = load('imageStroke', deps);
  const draws = [];
  const ctx = {
    drawImage: (...args) => draws.push(args),
    clearRect() {},
    getImageData: () => ({ data: new Uint8ClampedArray(16) })
  };
  const { commitLiquifySessionToStroke, createLiquifySession } = load('liquifyUtils', {
    ...deps, ctx, './canvasRenderer': { renderStroke: paintImageStroke }
  });
  const pixels = new Uint8ClampedArray(16);
  pixels[15] = 255;
  const stroke = commitLiquifySessionToStroke({ width: 2, height: 2, pixels, canvas: {} });
  draws.length = 0;
  const image = cache.getCachedImage(stroke.imageDataUrl);
  paintImageStroke(ctx, stroke);
  assert.equal(draws.length, 1);
  const crop = cache.pendingCrop(image);
  assert.deepEqual(draws[0], [crop, 1, 1, 1, 1]);
  const next = createLiquifySession([stroke], 2, 2);
  assert.ok(next);
  assert.deepEqual(draws[1], draws[0]);
  Object.assign(image, { complete: true, naturalWidth: 1, naturalHeight: 1 });
  image.onload();
  assert.equal(crop.width, 0);
  paintImageStroke(ctx, stroke);
  assert.deepEqual(draws[2], [image, 1, 1, 1, 1]);
});

test('only one oversized preview can bypass the shared budget until decode', () => {
  const { getCachedImage, pendingCrop } = load('layerResolver');
  const large = () => ({ width: 3840, height: 2160 });
  assert.equal(pendingCrop(getCachedImage('normal', large())), undefined);
  const crop = large();
  const first = getCachedImage('first', crop, true);
  assert.equal(pendingCrop(first), crop);
  assert.equal(pendingCrop(getCachedImage('second', large(), true)), undefined);
  first.onerror();
  assert.equal(crop.width, 0);
  assert.ok(pendingCrop(getCachedImage('third', large(), true)));
});
