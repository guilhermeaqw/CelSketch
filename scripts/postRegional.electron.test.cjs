const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

// Pixel proof for the pen-up regional post/adjustment pass: inside
// dirty+halo it must match the full-canvas pass, and outside the work
// rect (dirty+2*halo) it must not touch a single pixel.
async function test(api) {
  const W = 640, H = 480;
  const surface = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const raw = surface();
  const src = raw.getContext('2d');
  src.fillStyle = '#f4ead8'; src.fillRect(0, 0, W, H);
  for (let i = 0; i < 30; i++) {
    src.fillStyle = 'hsla(' + i * 47 + ',85%,' + (30 + i % 5 * 14) + '%,.8)';
    src.fillRect((i * 83) % W, (i * 61) % H, 90, 70);
  }
  src.fillStyle = '#ffffff';
  src.beginPath(); src.arc(320, 240, 46, 0, 7); src.fill();
  src.fillStyle = '#101018'; src.fillRect(300, 220, 42, 42);
  const read = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const rawPixels = read(raw);
  const copyOf = () => {
    const c = surface();
    const ctx = c.getContext('2d');
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(raw, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    return c;
  };
  const diff = (a, b, rect, inside) => {
    let max = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inRect = x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
      if (inRect !== inside) continue;
      const i = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) max = Math.max(max, Math.abs(a[i + k] - b[i + k]));
    }
    return max;
  };
  const dirty = { x: 296, y: 216, width: 48, height: 48 };
  const results = {};

  // 1. CPU post regional vs full, per effect family and combined.
  const settingsList = {
    bloom: { bloomIntensity: 70, bloomRadius: 18, bloomThreshold: 150 },
    offsets: { motionBlur: 16, motionBlurAngle: 30, chromaticAberration: 9 },
    perPixel: { vignette: 45, filmGrain: 30 },
    combined: {
      bloomIntensity: 55, bloomRadius: 14, bloomThreshold: 165, motionBlur: 10,
      motionBlurAngle: -20, chromaticAberration: 6, vignette: 30, filmGrain: 18
    }
  };
  for (const [name, patch] of Object.entries(settingsList)) {
    const settings = {
      enabled: true, bloomIntensity: 0, bloomRadius: 14, bloomThreshold: 175,
      chromaticAberration: 0, vignette: 0, motionBlur: 0, motionBlurAngle: 0,
      filmGrain: 0, ...patch
    };
    const rects = api.regionalRects(dirty, api.postHalo(settings), W, H);
    if (!rects) throw Error(name + ': no regional rects');
    const full = copyOf();
    api.applyPostProcessToCanvas(full, settings, { revision: {}, cpuOnly: true });
    const regional = copyOf();
    api.applyPostProcessToCanvas(regional, settings, { revision: {}, cpuOnly: true, write: rects.out });
    results[name] = {
      inside: diff(read(regional), read(full), rects.out, true),
      outsideWork: diff(read(regional), rawPixels, rects.work, false)
    };
  }

  // 2. Spatial adjustment (blur + tonal + bloom/chromatic post, partial
  // opacity, mask) regional vs full.
  {
    const layer = {
      id: 'adj', adjustment: true, visible: true, opacity: 0.85, maskLayerId: 'mask',
      effects: { blur: 3, curveMid: 140, glow: 0, glowColor: '', dropShadow: false },
      // Chromatic only: the full pass runs on GPU, the regional pass on
      // CPU, and this is the term both implementations compute identically.
      postProcess: {
        enabled: true, bloomIntensity: 0, bloomRadius: 12, bloomThreshold: 160,
        chromaticAberration: 5, vignette: 0, motionBlur: 0, motionBlurAngle: 0, filmGrain: 0
      }
    };
    const layers = [layer, { id: 'mask', type: 'drawing', visible: true, opacity: 1 }];
    const drawMask = ctx => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W * 0.75, H); };
    const out = api.expandRect(dirty, api.adjustmentHalo(layer), W, H);
    const work = api.expandRect(out, api.adjustmentHalo(layer), W, H);
    const full = copyOf();
    api.applyAdjustment(full.getContext('2d'), layer, layers, 1, drawMask, 1, '#fff');
    const regional = copyOf();
    api.applyAdjustment(regional.getContext('2d'), layer, layers, 1, drawMask, 1, '#fff', out);
    results.adjustment = {
      inside: diff(read(regional), read(full), out, true),
      outsideWork: diff(read(regional), rawPixels, work, false)
    };
  }

  // 3. Ring preservation: scribbling the work rect and restoring leaves
  // the ring exact and the output rect scribbled.
  {
    const c = copyOf();
    const rects = api.regionalRects(dirty, 60, W, H);
    const restore = api.preserveRegion(c, rects.work, rects.out);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(rects.work.x, rects.work.y, rects.work.width, rects.work.height);
    restore();
    const pixels = read(c);
    results.ring = {
      ring: diff(pixels, rawPixels, rects.out, false),
      outChanged: diff(pixels, rawPixels, rects.out, true)
    };
  }

  // 4. GPU pen-up simulation: retained processed surface, recompose only
  // the work rect, regional GPU pass copying only the output rect, ring
  // restored. Must match a full GPU pass of the new raw frame.
  {
    const settings = {
      enabled: true, bloomIntensity: 60, bloomRadius: 16, bloomThreshold: 160,
      chromaticAberration: 4, vignette: 25, motionBlur: 8, motionBlurAngle: 15, filmGrain: 12
    };
    const rects = api.regionalRects(dirty, api.postHalo(settings), W, H);
    const retained = copyOf();
    const revision1 = {};
    const gpuOk = api.applyPostProcessWebGL(retained, settings, { revision: revision1 });
    if (gpuOk) {
      // New ink inside dirty only.
      const next = copyOf();
      const nctx = next.getContext('2d');
      nctx.fillStyle = '#ffffff'; nctx.fillRect(dirty.x, dirty.y, dirty.width, dirty.height);
      nctx.fillStyle = '#2020ff'; nctx.fillRect(dirty.x + 8, dirty.y + 8, 32, 32);
      const restore = api.preserveRegion(retained, rects.work, rects.out);
      const rctx = retained.getContext('2d');
      rctx.clearRect(rects.work.x, rects.work.y, rects.work.width, rects.work.height);
      rctx.drawImage(next, rects.work.x, rects.work.y, rects.work.width, rects.work.height,
        rects.work.x, rects.work.y, rects.work.width, rects.work.height);
      const ok = api.applyPostProcessWebGL(retained, settings,
        { revision: {}, previous: revision1, dirty, write: rects.out });
      restore();
      const full = surface();
      const fctx = full.getContext('2d');
      fctx.globalCompositeOperation = 'copy';
      fctx.drawImage(next, 0, 0);
      fctx.globalCompositeOperation = 'source-over';
      api.applyPostProcessWebGL(full, settings, { revision: {} });
      results.gpu = { ok, everywhere: diff(read(retained), read(full), { x: 0, y: 0, width: W, height: H }, true) };
    } else results.gpu = { ok: false, everywhere: -1 };
  }
  return results;
}

app.whenReady().then(async () => {
  const src = buildSync({
    stdin: {
      contents: [
        "export { applyPostProcessToCanvas } from './src/utils/postProcessUtils';",
        "export { applyPostProcessWebGL } from './src/utils/webglPostProcess';",
        "export { applyAdjustment } from './src/utils/adjustmentStack';",
        "export { postHalo, adjustmentHalo, regionalRects, expandRect } from './src/tiles/postHalo';",
        "export { preserveRegion } from './src/utils/regionPreserve';"
      ].join('\n'),
      resolveDir: process.cwd(), loader: 'ts'
    },
    bundle: true, write: false, format: 'iife', globalName: 'api'
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const result = await win.webContents.executeJavaScript(src + ';(' + test + ')(api)');
  console.log(result);
  for (const name of ['bloom', 'offsets', 'perPixel', 'combined', 'adjustment']) {
    assert.ok(result[name].inside <= 2, name + ' inside diff ' + result[name].inside);
    assert.equal(result[name].outsideWork, 0, name + ' touched pixels outside work');
  }
  assert.equal(result.ring.ring, 0);
  assert.ok(result.ring.outChanged > 0);
  if (result.gpu.ok) assert.ok(result.gpu.everywhere <= 2, 'gpu diff ' + result.gpu.everywhere);
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
