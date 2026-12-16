// Run with electron scripts/qa-symmetry58.cjs
const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'celsketch-sym58-'));
app.setPath('userData', profile);
app.setPath('sessionData', profile);

function check() {
  const { symmetryCopies, createLiveDabState, renderLiveStrokeIncremental, paintSymmetricDabs } = qa;
  const width = 256, height = 224;
  function oldPaint(ctx, stroke, settings, w, h, states) {
    symmetryCopies(stroke, settings, w, h).forEach((copy, i) => {
      renderLiveStrokeIncremental(ctx, copy, states[i] ??= createLiveDabState(), false);
    });
  }
  function surface() {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas.getContext('2d', { willReadFrequently: true });
  }
  const read = ctx => new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer);
  const median = times => times.sort((a,b) => a-b)[times.length >> 1];
  const rows = [];
  const failures = [];
  let checks = 0;
  for (const [preset, mode, sectors, count, first] of [
    ['node_mina', 'radial', 8, 480, 1],
    ['sai_pencil', 'vertical', 2, 360, 2],
    ['sai_marker', 'horizontal', 2, 320, 9],
    ['node_trama', 'cross', 4, 420, 1],
    ['node_trama', 'radial', 6, 510, 4],
    ['sai_marker', 'radial', 16, 600, 1],
    ['sai_pencil', 'cross', 4, 300, 17],
    ['node_mina', 'vertical', 2, 375, 3]
  ]) {
    const label = [preset, mode, sectors, count, first].join('/');
    const settings = { mode, sectors, x: first === 1 ? null : 121.25, y: first === 1 ? null : 107.75 };
    const batches = [];
    const points = [];
    for (let i = 0; i < count; i++) {
      // Repeated and tiny initial movements exercise the deferred hatch tangent.
      const t = i < 13 ? Math.floor(i / 2) * .0008 : (i - 12) * .021;
      points.push({ x: 127 + 64*Math.cos(t), y: 110 + 49*Math.sin(1.8*t),
        pressure: .54 + .45*Math.sin(i*.087), elapsedMs: i*4 });
    }
    for (let i = 0, n = 0; i < count; n++) {
      const length = n ? [1, 1, 2, 5, 3, 11, 4, 7, 2, 13][(n-1)%10] : first;
      batches.push(points.slice(i, i + length));
      i += length;
    }
    function runner(paint) {
      const ctx = surface();
      const stroke = { id: label, tool: preset === 'sai_pencil' ? 'pencil' : 'brush',
        size: 13, color: '#2753ad', opacity: .72, smoothing: 0, preset, points: [] };
      let states;
      function reset() {
        ctx.clearRect(0, 0, width, height);
        stroke.points = [];
        states = [];
      }
      function step(batch) {
        stroke.points.push(...batch);
        paint(ctx, stroke, settings, width, height, states);
      }
      function time() {
        reset();
        const start = performance.now();
        for (const batch of batches) step(batch);
        ctx.getImageData(0, 0, 1, 1); // Flush once per stroke, outside pixel validation.
        return performance.now() - start;
      }
      reset();
      return { ctx, step, time };
    }
    const a = runner(oldPaint), b = runner(paintSymmetricDabs);
    let end = 0, firstMismatch, changed = 0;
    for (const batch of batches) {
      end += batch.length;
      a.step(batch);
      b.step(batch);
      const expected = read(a.ctx), actual = read(b.ctx);
      changed = 0;
      for (let i = 0; i < expected.length; i++) {
        if (expected[i] !== actual[i]) {
          changed++;
          firstMismatch ??= { end, x: i % width, y: Math.floor(i / width) };
        }
      }
      checks++;
      if (end === count && !expected.some(Boolean)) throw Error('Empty baseline: ' + label);
    }
    if (firstMismatch) failures.push({ label, firstMismatch, finalDifferentPixels: changed });
    const times = [[], []];
    for (let i = 0; i < 9; i++) {
      for (const j of i%2 ? [1,0] : [0,1]) {
        const ms = (j ? b : a).time();
        if (i >= 2) times[j].push(ms);
      }
    }
    const [oldMs, newMs] = times.map(median);
    rows.push({ label, batches: batches.length, oldMs: +oldMs.toFixed(2),
      newMs: +newMs.toFixed(2), speedup: +(oldMs/newMs).toFixed(2) });
  }
  return { checks, rows, failures };
}

app.whenReady().then(async () => {
  const code = buildSync({
    stdin: { resolveDir: path.resolve(__dirname, '..'), contents: `
      export { symmetryCopies } from './src/utils/symmetry';
      export { createLiveDabState, renderLiveStrokeIncremental } from './src/utils/canvasRenderer';
      export { paintSymmetricDabs } from './src/utils/liveSymmetry';
    ` },
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'qa'
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('data:text/html,<body></body>');
  const result = await win.webContents.executeJavaScript(code + '\n(' + check + ')()');
  console.table(result.rows);
  console.log(result.failures.length ? 'FAIL' : 'PASS', result.checks, 'RGBA comparisons', JSON.stringify(result.failures));
  app.exit(result.failures.length ? 1 : 0);
}).catch(error => { console.error(error); app.exit(1); });
