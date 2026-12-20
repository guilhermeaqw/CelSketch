const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { runInNewContext } = require('node:vm');

const code = buildSync({
  entryPoints: [require.resolve('../src/tiles/postHalo.ts')],
  bundle: true, write: false, format: 'iife', globalName: 'halo'
}).outputFiles[0].text;
const halo = runInNewContext(code + '\nhalo', {});

const post = patch => ({
  enabled: true, bloomIntensity: 0, bloomRadius: 14, bloomThreshold: 175,
  chromaticAberration: 0, vignette: 0, motionBlur: 0, motionBlurAngle: 0,
  filmGrain: 0, ...patch
});

test('post halo covers every spatial term and ignores per-pixel terms', () => {
  assert.equal(halo.postHalo(null), 0);
  assert.equal(halo.postHalo(post({ enabled: false, bloomIntensity: 80 })), 0);
  assert.equal(halo.postHalo(post({})), 0);
  // Vignette/grain are per-pixel: only the safety pad.
  assert.equal(halo.postHalo(post({ vignette: 40, filmGrain: 20 })), 4);
  const bloom = halo.postHalo(post({ bloomIntensity: 50, bloomRadius: 18 }));
  assert.ok(bloom >= 6 * 9 + 16);
  const offsets = halo.postHalo(post({ motionBlur: 28, chromaticAberration: 24 }));
  assert.equal(offsets, 28 + 24 + 4);
  // Caps match the implementations, however large the settings get.
  assert.equal(halo.postHalo(post({ motionBlur: 900, chromaticAberration: 900 })), offsets);
  assert.ok(halo.postHalo(post({ bloomIntensity: 50, bloomRadius: 900 })) <= 6 * 36 + 20);
});

test('adjustment and stack halos accumulate sequential passes', () => {
  const layer = patch => ({ adjustment: true, visible: true, ...patch });
  assert.equal(halo.adjustmentHalo(layer({ visible: false, postProcess: post({ bloomIntensity: 50 }) })), 0);
  assert.equal(halo.adjustmentHalo({ visible: true, postProcess: post({ bloomIntensity: 50 }) }), 0);
  const blur = halo.adjustmentHalo(layer({ effects: { blur: 5, glow: 0, glowColor: '', dropShadow: false } }));
  assert.equal(blur, 17);
  const a = layer({ postProcess: post({ chromaticAberration: 10 }) });
  const b = layer({ effects: { blur: 2, glow: 0, glowColor: '', dropShadow: false } });
  const total = halo.stackHalo([a, b, { visible: true }], post({ motionBlur: 6 }));
  assert.equal(total, halo.adjustmentHalo(a) + halo.adjustmentHalo(b) + halo.postHalo(post({ motionBlur: 6 })));
});

test('regional rects expand dirty by halo twice and refuse full-canvas work', () => {
  const rects = halo.regionalRects({ x: 400, y: 300, width: 40, height: 30 }, 50, 1920, 1080);
  assert.deepEqual({ ...rects.out }, { x: 350, y: 250, width: 140, height: 130 });
  assert.deepEqual({ ...rects.work }, { x: 300, y: 200, width: 240, height: 230 });
  // Clamped at the canvas edge.
  const edge = halo.regionalRects({ x: 0, y: 0, width: 20, height: 20 }, 50, 800, 600);
  assert.deepEqual({ ...edge.out }, { x: 0, y: 0, width: 70, height: 70 });
  // Output covering most of the canvas falls back to the full pass.
  assert.equal(halo.regionalRects({ x: 0, y: 0, width: 700, height: 500 }, 50, 800, 600), undefined);
  assert.equal(halo.regionalRects({ x: 0, y: 0, width: 0, height: 10 }, 5, 800, 600), undefined);
  assert.equal(halo.regionalRects({ x: 900, y: 0, width: 10, height: 10 }, 5, 800, 600), undefined);
  assert.ok(halo.rectContains({ x: 0, y: 0, width: 100, height: 100 }, { x: 10, y: 10, width: 20, height: 20 }));
  assert.ok(!halo.rectContains({ x: 0, y: 0, width: 100, height: 100 }, { x: 90, y: 10, width: 20, height: 20 }));
});
