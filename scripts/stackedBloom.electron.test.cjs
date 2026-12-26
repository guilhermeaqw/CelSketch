const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');

app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);
const gpu = process.env.CS_BLOOM_GPU==='1';
if(!gpu)app.disableHardwareAcceleration();

function test(api, tolerance, gpu) {
  const W = gpu?1537:1536, H = gpu?1345:1344;
  const base = { ...api.DEFAULT_POST_PROCESS, enabled: true };
  const lower = {
    ...base, bloomIntensity: 55, bloomRadius: 18, chromaticAberration: 1.5,
    vignette: 22, filmGrain: 6
  };
  const top = { ...base, bloomIntensity: 70, bloomRadius: 40 };
  const layers = ['bottom', 'middle', 'top'].map((id, i) => ({
    id, adjustment: true, visible: true, opacity: 1, postProcess: i === 2 ? top : { ...lower }
  }));
  const surface = () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    return canvas.getContext('2d', { willReadFrequently: true });
  };
  const raw = surface();
  raw.fillStyle = '#182033';
  raw.fillRect(0, 0, W, H);
  // Bright edges on both sides of the output boundary exercise the sampling ring.
  for (let i = 0; i < 420; i++) {
    raw.fillStyle = ['#fff', '#ffed95', '#68faff', '#e64285'][i % 4];
    raw.fillRect(i * 137 % W, i * 83 % H, 17 + i % 61, 53);
  }
  const full = surface();
  full.drawImage(raw.canvas, 0, 0);
  const reference = layers.map(({ postProcess }) => {
    api.applyPostProcessToCanvas(full.canvas, postProcess, { revision: {}, cpuOnly: !gpu });
    return full.getImageData(0, 0, W, H).data;
  });

  const results = [];
  // An odd origin shifts the left/top of the half-resolution bloom crop. Both edges must align.
  for (const offset of [0, 1]) {
    const dirty = { x: 636 + offset, y: 612 + offset, width: 48, height: 40 };
    const rects = api.regionalRects(dirty, api.stackHalo(layers), W, H);
    if (!rects) throw Error('Expected regional processing');
    const { work, out } = rects;
    const regional = surface();
    regional.drawImage(raw.canvas, work.x, work.y, work.width, work.height,
      work.x, work.y, work.width, work.height);

    // As in createBandPainter, earlier adjustments must feed every later halo.
    let suffix = rects.halo;
    if(gpu){
      const passes=layers.map(layer=>{suffix-=api.adjustmentHalo(layer);
        return {post:layer.postProcess,write:api.expandRect(out,suffix,W,H)};
      });
      if(!api.postChain(regional.canvas,passes))throw Error('Missing hardware for GPU test');
    }
    layers.forEach((layer, index) => {
      if(gpu && index!==layers.length-1)return;
      if(!gpu)suffix -= api.adjustmentHalo(layer);
      const write = api.expandRect(out, suffix, W, H);
      if(!gpu)api.applyAdjustment(regional, layer, layers, 1, () => {}, 1, null, write);
      const actual = regional.getImageData(out.x, out.y, out.width, out.height).data;
      const expected = reference[index];
      let max = 0, changed = 0, overTolerance = 0, worst;
      for (let y = 0; y < out.height; y++) {
        for (let x = 0; x < out.width; x++) {
          const a = (y * out.width + x) * 4;
          const b = ((y + out.y) * W + x + out.x) * 4;
          let delta = 0;
          for (let k = 0; k < 4; k++) {
            delta = Math.max(delta, Math.abs(actual[a + k] - expected[b + k]));
          }
          if (delta) changed++;
          if (delta > tolerance) overTolerance++;
          if (delta > max) {
            max = delta;
            worst = [x + out.x, y + out.y];
          }
        }
      }
      results.push({ offset, layer: layer.id, changed, overTolerance, max, worst });
    });
  }
  return results;
}

app.whenReady().then(async () => {
  const src = buildSync({
    stdin: {
      contents: [
        "export { DEFAULT_POST_PROCESS, applyPostProcessToCanvas } from './src/utils/postProcessUtils';",
        "export { postChain } from './src/utils/webglPostProcess';",
        "export { applyAdjustment } from './src/utils/adjustmentStack';",
        "export { adjustmentHalo, stackHalo, regionalRects, expandRect } from './src/tiles/postHalo';"
      ].join('\n'),
      resolveDir: process.cwd(), loader: 'ts'
    },
    bundle: true, write: false, format: 'iife', globalName: 'api'
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const tolerance = 2; // Same per-channel allowance as postRegional.electron.test.cjs.
  const results = await win.webContents.executeJavaScript(src + ';(' + test + ')(api,' + tolerance + ','+gpu+')');
  console.table(results);
  const failures = results.filter(result => result.max > tolerance);
  assert.equal(failures.length, 0, 'Regional vs full: ' + JSON.stringify(failures));
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
