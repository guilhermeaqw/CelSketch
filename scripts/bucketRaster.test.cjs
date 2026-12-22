const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { runInNewContext } = require('node:vm');

const code = buildSync({
  entryPoints: [require.resolve('../src/utils/floodFill.ts')],
  bundle: true, platform: 'node', write: false
}).outputFiles[0].text;

function setup() {
  const source = new Uint8ClampedArray(5 * 4);
  source[11] = 255; // Black barrier at x=2.
  const reads = [];
  const document = {
    fonts: { status: 'loaded' },
    createElement() {
      const canvas = {};
      const ctx = {
        canvas, clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
        fillRect() {}, drawImage() {},
        getImageData() {
          reads.push(canvas);
          return { data: source.slice() };
        },
        createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
        putImageData(image) { canvas.bytes = [...image.data]; }
      };
      canvas.getContext = () => ctx;
      return canvas;
    }
  };
  const sandbox = { module: { exports: {} }, Image: class {}, document };
  runInNewContext(code, sandbox);
  const { performFloodFill } = sandbox.module.exports;
  const layers = [{ type: 'drawing', visible: true, id: 'a', frames: { 1: [] } }];
  function fill(cache, x, color, tolerance = 0, reference = 'all') {
    const result = performFloodFill(layers, 'a', reference, 1, 5, 1, x, 0, color,
      tolerance, 0, 0, null, false, cache);
    if (!result) return null;
    return [result.x, result.y, result.w, result.h, result.canvas.bytes];
  }
  return { fill, source, reads, document };
}

test('different seeds and colors share the source but recompute the cropped mask', () => {
  const { fill, reads } = setup();
  const cache = { eco: false };
  const left = fill(cache, 0, '#ff0000');
  const right = fill(cache, 4, '#00ff00');
  assert.deepEqual(left, [0, 0, 2, 1, [255, 0, 0, 255, 255, 0, 0, 255]]);
  assert.deepEqual(right, [3, 0, 2, 1, [0, 255, 0, 255, 0, 255, 0, 255]]);
  assert.equal(fill(cache, 0, '#0000ff', 255)[2], 5);
  assert.equal(reads.length, 1);
  assert.equal(reads[0].width, 0);
  assert.deepEqual(right, fill(undefined, 4, '#00ff00'));
  assert.equal(reads.length, 2);
});

test('new source revision and loading fonts force fresh reads, blank cels skip them', () => {
  const { fill, reads, source, document } = setup();
  const cache = { eco: true };
  document.fonts.status = 'loading';
  assert.equal(fill(cache, 0, '#ff0000')[2], 2);
  document.fonts.status = 'loaded';
  source[11] = 0;
  assert.equal(fill(cache, 0, '#ff0000')[2], 5);
  source[11] = 255;
  assert.equal(fill({ eco: true }, 0, '#ff0000')[2], 2);
  assert.equal(fill(undefined, 0, '#ff0000', 0, 'active')[2], 5);
  assert.equal(fill(cache, -1, '#ff0000'), null);
  assert.equal(reads.length, 3);
});

test('stage owns a fresh raster for each source revision and releases it outside paint', () => {
  const { readFileSync } = require('node:fs');
  const ts = require('typescript');
  const source = readFileSync(require.resolve('../src/components/stage/useStageBucket.ts'), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  let deps, value, raster;
  const imports = {
    react: {
      useMemo(make, keys) {
        if (!deps || keys.some((key, i) => !Object.is(key, deps[i]))) value = make();
        deps = keys;
        return value;
      },
      useCallback: fn => fn, useEffect() {}, useState: v => [v, () => {}],
      useRef: current => ({ current })
    },
    '../../store/useHarmonyStore': { useHarmonyStore: () => null },
    '../../utils/canvasRenderer': { isLayerEffectivelyVisible: () => true },
    '../../utils/floodFill': { performFloodFill(...args) { raster = args.at(-1); return null; } }
  };
  const sandbox = { exports: {}, require: id => imports[id], window: { clearTimeout() {} } };
  const symmetry = { exports: {}, require: sandbox.require };
  const helper = readFileSync(require.resolve('../src/components/stage/fillSymmetry.ts'), 'utf8');
  runInNewContext(ts.transpileModule(helper, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText, symmetry);
  imports['./fillSymmetry'] = symmetry.exports;
  runInNewContext(js, sandbox);
  const scene = {
    activeTool: 'paint', layers: ['a', 'b'].map(id => ({ id, type: 'drawing' })),
    activeLayerId: 'a', bucketReference: 'all', currentFrame: 1, canvasWidth: 5, canvasHeight: 1,
    isEcoMode: false, pushRecentColor() {}
  };
  const surfaces = { imageTick: 0 };
  function probe() {
    sandbox.exports.useStageBucket({
      scene, surfaces, feedback: {}, selection: {}, gesture: {}, transformState: {}
    }).applyBucket({ x: 0, y: 0 });
    return raster;
  }
  let previous = probe();
  assert.ok(previous);
  scene.activeColor = '#112233';
  scene.bucketTolerance = 42;
  assert.equal(probe(), previous);
  for (const change of [
    { currentFrame: 2 }, { activeLayerId: 'b' }, { bucketReference: 'other' },
    { canvasWidth: 7 }, { canvasHeight: 3 }, { layers: [...scene.layers] }, { isEcoMode: true }
  ]) {
    Object.assign(scene, change);
    const next = probe();
    assert.ok(next);
    assert.notEqual(next, previous);
    previous = next;
  }
  surfaces.imageTick++;
  assert.notEqual(probe(), previous);
  const bucket = probe();
  const wand = () => sandbox.exports.useStageBucket({
    scene, surfaces, feedback: {}, selection: {}, gesture: {}, transformState: {}
  }).wandRaster;
  scene.activeTool = 'magicwand';
  const first = wand();
  assert.ok(first);
  assert.notEqual(first, bucket);
  scene.bucketTolerance++;
  assert.equal(wand(), first);
  surfaces.imageTick++;
  const loaded = wand();
  assert.notEqual(loaded, first);
  scene.layers = [...scene.layers];
  assert.notEqual(wand(), loaded);
  scene.activeTool = 'brush';
  assert.equal(wand(), undefined);
  assert.equal(probe(), undefined);
  scene.activeTool = 'paint';
  scene.isPlaying = true;
  assert.equal(probe(), undefined);
});

test('alpha plane serves transparent seeds on canvases too large for the RGBA cache', () => {
  const { fill, reads } = setup();
  // Barrier alpha at x=2, transparent elsewhere: 1 byte/pixel, no source read.
  const cache = { eco: false, alpha: new Uint8Array([0, 0, 255, 0, 0]) };
  assert.deepEqual(fill(cache, 0, '#ff0000'),
    [0, 0, 2, 1, [255, 0, 0, 255, 255, 0, 0, 255]]);
  assert.deepEqual(fill(cache, 4, '#00ff00'),
    [3, 0, 2, 1, [0, 255, 0, 255, 0, 255, 0, 255]]);
  assert.equal(reads.length, 0);
  // An opaque seed cannot be answered from alpha alone: fresh source read.
  fill(cache, 2, '#0000ff');
  assert.equal(reads.length, 1);
});
