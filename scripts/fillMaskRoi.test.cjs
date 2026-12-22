const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { runInNewContext } = require('node:vm');

function load(entry, sandbox = {}) {
  const code = buildSync({
    stdin: { contents: entry, resolveDir: require('path').resolve(__dirname, '..'), loader: 'ts' },
    bundle: true, platform: 'node', write: false
  }).outputFiles[0].text;
  const box = { module: { exports: {} }, exports: {}, Image: class {}, ...sandbox };
  box.exports = box.module.exports;
  runInNewContext(code, box);
  return box.module.exports;
}

let seed = 424242;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

test('expandMaskInPlace matches copy-per-pass, including border sources and gates', () => {
  const { expandMaskInPlace } = load(`export { expandMaskInPlace } from './src/utils/maskExpand.ts';`);
  for (let t = 0; t < 200; t++) {
    const w = 1 + Math.floor(rnd() * 24), h = 1 + Math.floor(rnd() * 24);
    const passes = Math.floor(rnd() * 6);
    const base = new Uint8Array(w * h), gate = new Uint8Array(w * h);
    for (let i = 0; i < base.length; i++) {
      base[i] = rnd() < 0.2 ? 1 : 0;
      gate[i] = rnd() < 0.8 ? 1 : 0;
    }
    const exMinX = Math.floor(rnd() * w), exMinY = Math.floor(rnd() * h);
    const exMaxX = exMinX + Math.floor(rnd() * (w - exMinX));
    const exMaxY = exMinY + Math.floor(rnd() * (h - exMinY));
    let ref = new Uint8Array(base);
    for (let p = 0; p < passes; p++) {
      const next = new Uint8Array(ref);
      for (let y = Math.max(1, exMinY); y <= Math.min(h - 2, exMaxY); y++)
        for (let x = Math.max(1, exMinX); x <= Math.min(w - 2, exMaxX); x++) {
          const i = y * w + x;
          if (!ref[i]) continue;
          for (const n of [i - 1, i + 1, i - w, i + w]) if (gate[n]) next[n] = 1;
        }
      ref = next;
    }
    const got = expandMaskInPlace(new Uint8Array(base), w, h, passes,
      exMinX, exMinY, exMaxX, exMaxY, i => !!gate[i]);
    assert.deepEqual([...got], [...ref], `${w}x${h} passes=${passes}`);
    assert.ok([...got].every(v => v === 0 || v === 1), 'labels normalized to 0/1');
  }
});

test('wand mask: close-gap seals a 2px gap, expand stays in bounds, tiny canvases work', () => {
  const { buildWandMask } = load(`export { buildWandMask } from './src/utils/magicWandMask.ts';`);
  // 9x5 transparent, opaque vertical barrier at x=4 with a gap at y=2.
  const w = 9, h = 5, src = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) if (y !== 2) src[(y * w + 4) * 4 + 3] = 255;
  const open = buildWandMask(src, w, h, 0, 2, 32, 0, 0);
  assert.equal(open.exMaxX, 8, 'gap leaks without close-gap');
  const closed = buildWandMask(src, w, h, 0, 2, 32, 0, 4);
  assert.ok(closed.exMaxX <= 4, 'close-gap seals the barrier');
  assert.equal(closed.mask[2 * w + 8], 0);
  const expanded = buildWandMask(src, w, h, 0, 2, 32, 2, 4);
  assert.ok(expanded.mask[2 * w + 5], 'expand crosses 2px past the region edge');
  assert.ok([...expanded.mask].every(v => v === 0 || v === 1));
  const tiny = buildWandMask(new Uint8ClampedArray(4), 1, 1, 0, 0, 32, 4, 48);
  assert.deepEqual([...tiny.mask], [1]);
});

test('chamfer closing seals gaps without mutating the barrier', () => {
  const { chamferMorphClose } = load(`export { chamferMorphClose } from './src/utils/smartFillBarriers.ts';`);
  const w = 21, h = 11, barrier = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (x <= 8 || x >= 12) barrier[y * w + x] = 1; // 3px channel at x=9..11
  const before = [...barrier];
  const closed = chamferMorphClose(barrier, w, h, 8);
  assert.equal(closed[5 * w + 10], 1, '3px gap sealed');
  assert.deepEqual([...barrier], before, 'input untouched (rescue schedule reuses it)');
  assert.equal(chamferMorphClose(barrier, w, h, 0), barrier, 'gap 0 is identity');
});

function recordingDocument(created, alphaRect) {
  return {
    createElement() {
      const canvas = { _w: 0, _h: 0, maxW: 0, maxH: 0, calls: [] };
      Object.defineProperties(canvas, {
        width: { get() { return this._w; }, set(v) { this._w = v; this.maxW = Math.max(this.maxW, v); } },
        height: { get() { return this._h; }, set(v) { this._h = v; this.maxH = Math.max(this.maxH, v); } }
      });
      const ctx = {
        canvas, fillStyle: '', globalCompositeOperation: 'source-over',
        save() {}, restore() {}, resetTransform() {},
        scale(...a) { canvas.calls.push(['scale', ...a]); },
        translate(...a) { canvas.calls.push(['translate', ...a]); },
        beginPath() {}, closePath() {}, fill() {}, fillRect() {}, drawImage() {},
        moveTo(...a) { canvas.calls.push(['moveTo', ...a]); },
        lineTo(...a) { canvas.calls.push(['lineTo', ...a]); },
        rect(...a) { canvas.calls.push(['rect', ...a]); },
        getImageData(x, y, gw, gh) {
          canvas.calls.push(['getImageData', x, y, gw, gh]);
          const data = new Uint8ClampedArray(gw * gh * 4);
          if (alphaRect) {
            for (let j = 2; j < gh - 2; j++)
              for (let i = 2; i < gw - 2; i++) data[(j * gw + i) * 4 + 3] = 255;
          }
          return { data };
        }
      };
      canvas.getContext = () => ctx;
      created.push(canvas);
      return canvas;
    }
  };
}

test('clip mask rasterizes only the ROI canvas, shifted by the ROI origin', () => {
  const created = [];
  const { buildClipMaskLocal } = load(
    `export { buildClipMaskLocal } from './src/utils/fillRaster.ts';`,
    { document: recordingDocument(created, true) });
  const poly = [[{ x: 100, y: 80 }, { x: 160, y: 80 }, { x: 160, y: 140 }, { x: 100, y: 140 }]];
  const mask = buildClipMaskLocal(poly, false, 8192, 8192, 90, 70, 80, 80);
  assert.equal(created[0].maxW, 80, 'ROI width, not full canvas');
  assert.equal(created[0].maxH, 80, 'ROI height, not full canvas');
  assert.deepEqual(created[0].calls.find(c => c[0] === 'moveTo'), ['moveTo', 10, 10]);
  assert.deepEqual(created[0].calls.find(c => c[0] === 'getImageData'),
    ['getImageData', 0, 0, 80, 80]);
  assert.equal(mask.length, 80 * 80);
  // Inverted clip: the full-canvas rect is shifted into ROI coordinates.
  created.length = 0;
  buildClipMaskLocal(poly, true, 8192, 8192, 90, 70, 80, 80);
  assert.deepEqual(created[0].calls.find(c => c[0] === 'rect'),
    ['rect', -90, -70, 8192, 8192]);
});

test('selection add/subtract rasterizes the union ROI; inverted base stays full-frame', () => {
  const created = [];
  const { combineSelections } = load(
    `export { combineSelections } from './src/utils/selectionUtils.ts';`,
    { document: recordingDocument(created, true) });
  const box = (x, y, r, b) => [{ x, y }, { x: r, y }, { x: r, y: b }, { x, y: b }];
  const existing = [box(100, 100, 220, 220)];
  const added = combineSelections(existing, false, box(180, 160, 300, 280), false, 'add', 8192, 8192);
  assert.ok(created[0].maxW <= 202 && created[0].maxH <= 182,
    `union ROI canvas, got ${created[0].maxW}x${created[0].maxH}`);
  assert.ok(added.polys.length > 0);
  for (const poly of added.polys) for (const p of poly) {
    assert.ok(p.x >= 100 && p.x <= 300 && p.y >= 100 && p.y <= 280,
      'contours offset back to canvas coordinates');
  }
  created.length = 0;
  combineSelections(existing, false, box(180, 160, 300, 280), false, 'subtract', 8192, 8192);
  assert.ok(created[0].maxW <= 202, 'subtract also uses the ROI');
  created.length = 0;
  combineSelections(existing, true, box(180, 160, 300, 280), false, 'subtract', 8192, 8192);
  assert.ok(created[0].maxW > 1000, 'inverted base can reach every edge: full-frame raster');
  created.length = 0;
  combineSelections(existing, false, box(180, 160, 300, 280), true, 'add', 8192, 8192);
  assert.ok(created[0].maxW > 1000, 'added exterior can reach every edge: full-frame raster');
});

test('wand runs respect alpha deltas and stop at out-of-tolerance colors', () => {
  const { buildWandMask } = load(`export { buildWandMask } from './src/utils/magicWandMask.ts';`);
  const src = new Uint8ClampedArray([0,0,0,9, 5,6,7,10, 0,0,0,8, 0,0,0,10]);
  assert.deepEqual([...buildWandMask(src,4,1,1,0,1,0,0).mask], [1,1,0,0]);
  src.set([20,20,20,255, 22,20,20,255, 23,20,20,255, 20,20,20,255]);
  assert.deepEqual([...buildWandMask(src,4,1,0,0,2,0,0).mask], [1,1,0,0]);
});
