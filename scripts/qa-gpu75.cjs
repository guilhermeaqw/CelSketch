'use strict';

// node scripts/qa-gpu75.cjs [--memory=direct|region|webgl] (isolated timing/RAM only with flag)
// Run a sandboxed page without the editor, preload scripts or access to project data.
if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const run = spawnSync(require('electron'), [__filename, ...process.argv.slice(2)], {
    windowsHide: true, stdio: 'inherit', timeout: 180000
  });
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', require('node:fs').mkdtempSync(
    require('node:path').join(app.getPath('temp'), 'celsketch-gpu75-')
  ));
  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      width: 960, height: 540, show: false,
      webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true,
        backgroundThrottling: false, partition: 'qa-gpu75' }
    });
    await win.loadURL('data:text/html,<body style="margin:0"></body>');
    const { outputFiles } = require('esbuild').buildSync({
      entryPoints: [require.resolve('../src/tiles/gpuComposition.ts')],
      bundle: true, write: false, format: 'iife', globalName: 'gpu'
    });
    const probe = process.argv.find(a => a.startsWith('--memory='))?.split('=')[1];
    if (probe && !['direct','region','webgl'].includes(probe)) throw Error('Invalid memory probe');
    const memory = () => Math.round(app.getAppMetrics().reduce((sum, p) =>
      sum + p.memory.workingSetSize, 0) / 1024);
    const initial = memory();
    let peak = initial;
    const timer = setInterval(() => { peak = Math.max(peak, memory()); }, 100);
    const result = await win.webContents.executeJavaScript(
      outputFiles[0].text + '\n(' + compare.toString() + ')(gpu, ' + JSON.stringify(probe) + ')'
    );
    clearInterval(timer);
    const end = memory();
    result.electronWorkingSetMiB = { initial, peak: Math.max(peak, end), end };
    result.gpuCompositing = app.getGPUFeatureStatus().gpu_compositing;
    console.log(JSON.stringify({ chrome: process.versions.chrome, ...result }, null, 2));
    win.destroy();
    const mismatch = result.scenes?.some(scene => scene.results.some(sample =>
      sample.regionRGBA.changed || sample.canvasRGBA.changed > 0 || sample.webglRGBA.changed > 0
    ));
    app.exit(mismatch ? 1 : 0);
  }).catch(error => {
    console.error(error);
    app.exit(1);
  });
}

async function compare({ createGpuComposition, drawCanvasRegion }, probe) {
  function canvas(width, height) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  const useGL = !probe || probe === 'webgl';
  const output = canvas(1, 1);
  const gl = useGL && output.getContext('webgl2', {
    alpha: true, premultipliedAlpha: true, antialias: false,
    depth: false, stencil: false, preserveDrawingBuffer: true
  });
  if (useGL && !gl) throw Error('WebGL2 unavailable');
  const debug = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = gl && gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  const compositor = gl && createGpuComposition(gl);

  function stats(values) {
    values.sort((a, b) => a - b);
    const at = p => +values[Math.ceil(values.length * p) - 1].toFixed(3);
    return { median: at(.5), p95: at(.95), max: at(1) };
  }

  function diff(ref, candidate, w, h) {
    let changed = 0, max = 0, sum = 0, overTwo = 0;
    for (let y = 0; y < h; y += 512) {
      const read = ctx => ctx.getImageData(0, y, w, Math.min(512, h - y)).data;
      const a = read(ref), b = read(candidate);
      for (let i = 0; i < a.length; i += 4) {
        let worst = 0;
        for (let j = i; j < i + 4; j++) {
          const error = Math.abs(a[j] - b[j]);
          sum += error;
          worst = Math.max(worst, error);
        }
        if (worst) changed++;
        if (worst > 2) overTwo++;
        max = Math.max(max, worst);
      }
    }
    return { changed, overTwo, max, meanChannelError: +(sum / (4*w*h)).toFixed(5) };
  }

  async function scene(w, h, count, opaque) {
    const stage = canvas(w, h);
    document.body.replaceChildren(stage);
    const present = stage.getContext('2d', { willReadFrequently: false });
    present.globalCompositeOperation = 'copy';
    const flat = !probe && canvas(w, h).getContext('2d', { willReadFrequently: false });
    const local = !probe && canvas(w, h).getContext('2d', { willReadFrequently: false });
    if (gl) { output.width = w; output.height = h; }

    const layers = Array.from({ length: count }, (_, i) => {
      const ctx = canvas(w, h).getContext('2d', { willReadFrequently: false });
      if (!i && opaque) {
        ctx.fillStyle = '#f9f5ef';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.lineCap = 'round';
      for (let j = 0; j < 18; j++) {
        ctx.strokeStyle = ['#762a68', '#144ca6ad', '#ff970061'][j % 3];
        ctx.lineWidth = 2 + j;
        ctx.beginPath();
        ctx.moveTo((i * 97 + j * 157) % w, (i * 31 + j * 123) % h);
        ctx.quadraticCurveTo(w / 2, h / 2, (i * 173 + j * 243) % w, (i * 149 + j * 73) % h);
        ctx.stroke();
      }
      const alpha = [1, .65, .35][i % 3];
      if (!gl) return { ctx, alpha };
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return { ctx, texture, alpha };
    });

    function render(path, dirty, full = false, region) {
      const gpu = path === 'webgl';
      const start = performance.now();
      if (path === 'region') {
        const ctx = local || present;
        drawCanvasRegion(ctx, layers, region);
        ctx.getImageData(region?.x ?? 0, region?.y ?? 0, 1, 1);
        return performance.now() - start;
      }
      if (gpu) {
        compositor.draw(layers, dirty, region);
      } else {
        const dest = path === 'direct' ? present : flat;
        dest.globalCompositeOperation = 'source-over';
        dest.clearRect(0, 0, w, h);
        for (const layer of layers) {
          dest.globalAlpha = layer.alpha;
          dest.drawImage(layer.ctx.canvas, 0, 0);
        }
      }
      if (path !== 'direct') {
        present.globalAlpha = 1;
        present.globalCompositeOperation = 'copy';
        present.drawImage(gpu ? output : flat.canvas, 0, 0);
      }
      // Same completion barrier after presentation. Full readbacks are excluded from timing.
      if (!full) present.getImageData(region?.x ?? 0, region?.y ?? 0, 1, 1);
      const ms = performance.now() - start;
      if (gpu && (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)) throw Error('GL failure');
      return ms;
    }

    const results = [];
    for (const mode of probe ? ['region'] : ['resident', 'oneUpload', 'region']) {
      const samples = { direct: [], canvas: [], webgl: [], region: [] };
      const paths = probe ? [probe] : Object.keys(samples);
      if (gl) render('webgl', 'all');
      if (local || probe === 'region') render('region', 'all');
      let region;
      for (let i = 0; i < 36; i++) {
        if (i % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        const dirty = mode === 'resident' ? -1 : i % count;
        if (dirty >= 0) {
          const ctx = layers[dirty].ctx;
          ctx.fillStyle = i % 2 ? '#2079fc' : '#ec3135';
          const width = mode === 'region' && i % 2 ? 128 : 32;
          const height = width === 128 ? 128 : 24;
          const x = i === 35 ? w - width : (113 * i) % (w - width);
          const y = i === 35 ? h - height : ((mode === 'region' ? 97 : 67) * i) % (h - height);
          if (i % 3) ctx.fillRect(x, y, width, height);
          else ctx.clearRect(x, y, width, height);
          if (mode === 'region') region = { x, y, width, height };
        }
        for (let j = 0; j < paths.length; j++) {
          const path = paths[(i + j) % paths.length];
          const ms = render(path, dirty, false, region);
          if (i >= 6) samples[path].push(ms);
        }
      }
      if (probe) return { probe, ms: stats(samples[probe]), textureMiB: gl ? count*w*h*4/1048576 : 0 };
      // Read the preserved result before a full redraw can hide stale pixels.
      render('canvas', -1, true);
      render('direct', -1, true);
      const canvasRGBA = diff(present, flat, w, h);
      flat.globalAlpha = 1;
      flat.globalCompositeOperation = 'copy';
      flat.drawImage(output, 0, 0);
      const webglRGBA = diff(present, flat, w, h);
      results.push({
        mode, directMs: stats(samples.direct), canvasMs: stats(samples.canvas), webglMs: stats(samples.webgl),
        canvasRGBA, webglRGBA,
        regionMs: stats(samples.region), regionRGBA: diff(present, local, w, h)
      });
    }
    for (const layer of layers) {
      gl.deleteTexture(layer.texture);
      layer.ctx.canvas.width = 0;
    }
    local.canvas.width = flat.canvas.width = stage.width = 0;
    return { w, h, count, opaque, results };
  }
  if (probe) return scene(3840, 2160, 12, false);
  const scenes = [];
  for (const args of [[961, 541, 8, false], [1920, 1080, 12, true], [3840, 2160, 12, false], [3840, 2160, 12, true]]) {
    scenes.push(await scene(...args));
  }
  compositor.dispose();
  return { renderer, samplesPerPath: 30, scenes };
}
