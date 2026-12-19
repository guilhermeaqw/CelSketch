const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createExportFrameCache, celCacheable } = require('../src/utils/exportFrameCache.ts');
const { drawnStack } = require('../src/utils/drawnStack.ts');
const { mapFrameToPalette } = require('../src/utils/gifPalette.ts');
const { exportImages } = require('../src/utils/layerResolver.ts');

const stroke = () => ({ tool: 'brush', points: [{ x: 1, y: 1 }] });
const layer = (id, frames, extra = {}) => ({
  id, name: id, type: 'drawing', visible: true, locked: false, solo: false,
  opacity: 1, tagColor: '#000', frames, nodeX: 0, nodeY: 0, ...extra
});
const canvas = () => ({ width: 100, height: 100 });

test('hold frames claim by identity; changed cel, opacity, camera or bg miss', () => {
  const cache = createExportFrameCache(1024);
  const bg = layer('bg', { 1: [stroke()] }, { holdFrames: true });
  const fg = layer('fg', { 1: [stroke()], 4: [stroke()] }, { holdFrames: true });
  const layers = [fg, bg];
  const c = canvas();
  const claim = (f, ls = layers, bgColor = '#ffffff') =>
    cache.claimFrame(c, ls, f, 100, 100, bgColor, true, null);
  assert.equal(claim(1), false);
  assert.equal(claim(2), true); // hold: same cels
  assert.equal(claim(3), true);
  assert.equal(claim(4), false); // fg cel changed
  assert.equal(claim(5), true);
  // Invisible layer changing does not invalidate the frame.
  const hidden = layer('hidden', { 5: [stroke()] }, { visible: false });
  assert.equal(claim(5, [hidden, ...layers]), true);
  // Same cel, new opacity: composite changes, must miss.
  assert.equal(claim(5, [{ ...fg, opacity: 0.5 }, bg]), false);
  assert.equal(claim(5, [{ ...fg, opacity: 0.5 }, bg]), true);
  // Background color is part of the frame.
  assert.equal(claim(5, layers, null), false);
  cache.release();
});

test('empty cels, mask sources, adjustments and camera are in the signature', () => {
  const cache = createExportFrameCache(1024);
  const c = canvas();
  const empty = layer('empty', {}, { holdFrames: true });
  const mask = layer('mask', { 1: [stroke()], 2: [stroke()] }, { holdFrames: true });
  const masked = layer('masked', { 1: [stroke()] }, { holdFrames: true, maskLayerId: 'mask' });
  const hiddenMask = { ...mask, visible: false };
  const claim = (f, ls) => cache.claimFrame(c, ls, f, 100, 100, '#ffffff', true, null);
  assert.equal(claim(1, [empty, masked, hiddenMask]), false);
  assert.equal(claim(1, [empty, masked, hiddenMask]), true);
  assert.equal(claim(2, [empty, masked, hiddenMask]), false); // mask cel changed
  // Adjustment post settings change the pixels even with identical cels.
  const adj = layer('adj', {}, {
    adjustment: true,
    postProcess: { enabled: true, bloomIntensity: 10, bloomRadius: 5, bloomThreshold: 0.5, chromaticAberration: 0, vignette: 0, motionBlur: 0, motionBlurAngle: 0, filmGrain: 0 }
  });
  assert.equal(claim(2, [adj, masked, hiddenMask]), false);
  assert.equal(claim(2, [adj, masked, hiddenMask]), true);
  const adj2 = { ...adj, postProcess: { ...adj.postProcess, bloomIntensity: 20 } };
  assert.equal(claim(2, [adj2, masked, hiddenMask]), false);
  // Moving camera misses every frame; static camera holds.
  const cam = layer('cam', {}, {
    type: 'camera',
    cameraKeyframes: { 1: { x: 0, y: 0, zoom: 1, rotation: 0 }, 10: { x: 90, y: 0, zoom: 1, rotation: 0 } }
  });
  assert.equal(claim(2, [cam, masked, hiddenMask]), false);
  assert.equal(claim(3, [cam, masked, hiddenMask]), false);
  const stillCam = { ...cam, cameraKeyframes: { 1: { x: 0, y: 0, zoom: 1, rotation: 0 } } };
  assert.equal(claim(3, [stillCam, masked, hiddenMask]), false);
  assert.equal(claim(4, [stillCam, masked, hiddenMask]), true);
  cache.release();
});

test('raster LRU is byte-bounded, refreshes on hit and disposes on release', () => {
  const cache = createExportFrameCache(100 * 100 * 4 * 2); // two rasters
  const a = [stroke()], b = [stroke()], d = [stroke()];
  const ca = canvas(), cb = canvas(), cd = canvas();
  cache.store(a, ca);
  cache.store(b, cb);
  assert.equal(cache.raster(a, 100, 100), ca); // refresh a
  cache.store(d, cd); // evicts b (oldest), not a
  assert.equal(cb.width, 0);
  assert.equal(cache.raster(b, 100, 100), undefined);
  assert.equal(cache.raster(a, 100, 100), ca);
  const stats = cache.stats();
  assert.equal(stats.rasterEntries, 2);
  assert.equal(stats.rasterBytes, 100 * 100 * 4 * 2);
  assert.ok(stats.rasterHits >= 2 && stats.rasterMisses >= 1);
  // Size change invalidates rasters instead of stretching them.
  assert.equal(cache.raster(a, 50, 50), undefined);
  assert.equal(ca.width, 0);
  cache.release();
  assert.equal(cd.width, 0);
});

test('celCacheable rejects text and unsettled images, accepts plain ink', () => {
  assert.equal(celCacheable([stroke()]), true);
  assert.equal(celCacheable([{ tool: 'text', text: 'oi', points: [] }]), false);
  assert.equal(celCacheable([{ tool: 'image', imageDataUrl: 'never-loaded-' + Math.random(), points: [] }]), false);
});

test('drawnStack mirrors the renderer: groups, adjustments, masks, order', () => {
  const base = layer('base', { 1: [stroke()] });
  const clip = layer('clip', { 1: [stroke()] }, { clippingMask: true });
  const adj = layer('adj', {}, { adjustment: true });
  const adjClip = layer('adjClip', { 1: [stroke()] }, { clippingMask: true });
  const maskSrc = layer('maskSrc', { 1: [stroke()] }, { visible: false });
  const masked = layer('masked', { 1: [stroke()] }, { maskLayerId: 'maskSrc' });
  // Top-to-bottom document order.
  const entries = drawnStack([adjClip, adj, clip, base, masked, maskSrc], 1);
  // compositionOrder moves the adjustment after the clipping group, so
  // adjClip composites as a clipping child of base, exactly as rendered.
  assert.deepEqual(entries.map(e => e.layer.id), ['masked', 'base', 'clip', 'adjClip', 'adj']);
  assert.equal(entries[0].maskSource.id, 'maskSrc');
  // Invisible base drops its clipping group.
  const hiddenBase = { ...base, visible: false };
  assert.deepEqual(
    drawnStack([clip, hiddenBase, masked], 1).map(e => e.layer.id),
    ['masked']
  );
  // Empty base drops clipping children when the frame is known.
  const emptyBase = layer('base', {});
  assert.deepEqual(
    drawnStack([clip, emptyBase, masked], 1).map(e => e.layer.id),
    ['masked', 'base']
  );
});

test('gif palette scratch pool returns identical indices across frames', () => {
  const w = 16, h = 16;
  const frame = seed => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = (i * 37 + seed) % 256;
      data[i * 4 + 1] = (i * 91 + seed * 3) % 256;
      data[i * 4 + 2] = (i * 53 + seed * 7) % 256;
      data[i * 4 + 3] = 255;
    }
    return data;
  };
  const paletteA = [[0, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]];
  const paletteB = [[10, 10, 10], [200, 100, 50], [20, 200, 120]];
  for (const dither of [0, 0.85]) {
    const scratch = {};
    const rendered = new Uint8ClampedArray(w * h * 4);
    const first = mapFrameToPalette(frame(1), w, h, paletteA, dither, -1, null, rendered, scratch);
    const firstCopy = [...first];
    const second = mapFrameToPalette(frame(2), w, h, paletteB, dither, -1, null, rendered, scratch);
    assert.equal(second, first); // pooled index buffer
    assert.deepEqual(firstCopy,
      [...mapFrameToPalette(frame(1), w, h, paletteA, dither, -1, null, new Uint8ClampedArray(w * h * 4))]);
    assert.deepEqual([...second],
      [...mapFrameToPalette(frame(2), w, h, paletteB, dither, -1, null, new Uint8ClampedArray(w * h * 4))]);
  }
});

test('visible-only export loading skips hidden cels but keeps mask sources', async t => {
  const seen = [];
  const original = global.Image;
  t.after(() => { global.Image = original; });
  global.Image = class extends EventTarget {
    set src(url) {
      seen.push(url);
      setImmediate(() => {
        this.complete = true;
        this.dispatchEvent(new Event('load'));
      });
    }
  };
  const image = url => ({ tool: 'image', imageDataUrl: url, points: [] });
  const visible = layer('visible', { 1: [image('vis-' + Math.random())] });
  const hidden = layer('hidden', { 1: [image('hid-' + Math.random())] }, { visible: false });
  const maskSrc = layer('maskSrc', { 1: [image('msk-' + Math.random())] }, { visible: false });
  const masked = layer('masked', { 1: [stroke()] }, { maskLayerId: 'maskSrc' });
  const session = exportImages();
  try {
    await session.prepareFrame([visible, masked, maskSrc, hidden], 1, true);
    assert.equal(seen.length, 2);
    assert.ok(seen.some(u => u.startsWith('vis-')));
    assert.ok(seen.some(u => u.startsWith('msk-')));
    assert.ok(!seen.some(u => u.startsWith('hid-')));
  } finally {
    session.release();
  }
});
