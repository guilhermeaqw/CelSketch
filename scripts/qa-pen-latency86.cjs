// node scripts/qa-pen-latency86.cjs [--layers=502]
// QA_APP_ROOT may select another asar or extracted build for comparison.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const published = path.resolve(__dirname, '../release-celsketch/win-unpacked/resources/app.asar');
const root = path.resolve(process.env.QA_APP_ROOT || published);
process.env.QA_APP_ROOT = root;
if (!process.argv.some(a => a.startsWith('--layers='))) process.argv.push('--layers=502');
const layers = Number(process.argv.find(a => a.startsWith('--layers=')).slice(9));
const { launch, electronMain, targets } = require('./qa-graphics83.cjs');
const rounds = 20;

// Executed entirely in the renderer. No IPC or pixel readback during timing.
async function benchmark() {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const frame = () => new Promise(requestAnimationFrame);
  const canvas = document.querySelector('[data-drawing-canvas]');
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const w = Math.ceil(96 * canvas.width / rect.width);
  const h = Math.ceil(32 * canvas.height / rect.height);
  const pixels = () => ctx.getImageData((canvas.width-w)>>1, (canvas.height-h)>>1, w, h).data;
  const baseline = pixels();
  function changed() {
    const data = pixels();
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i]-baseline[i]) + Math.abs(data[i+3]-baseline[i+3]) > 20) n++;
    }
    return n;
  }
  async function stroke(erase) {
    function send(type, i) {
      const up = type === 'pointerup';
      const event = new PointerEvent(type, {
        pointerId: 91, pointerType: 'pen', isPrimary: true, bubbles: true, cancelable: true,
        buttons: up ? 0 : erase ? 32 : 1, button: type === 'pointermove' ? -1 : erase ? 5 : 0,
        pressure: up ? 0 : .8, clientX: x - 36 + 3*i, clientY: y
      });
      canvas.dispatchEvent(event);
    }
    async function timed(type, i) {
      const start = performance.now();
      send(type, i);
      const dispatch = performance.now() - start;
      // Two rAF callbacks give the editor a paint opportunity, not a display timestamp.
      await frame();
      await frame();
      return { dispatch, raf2: performance.now() - start };
    }
    await sleep(60);
    const pointerdown = await timed('pointerdown', 0);
    for (let i = 1; i <= 24; i++) {
      await sleep(8);
      send('pointermove', i);
    }
    const pointerup = await timed('pointerup', 24);
    await sleep(100);
    return { pointerdown, pointerup, pixels: changed() };
  }
  window.qaPair = async () => {
    const before = changed();
    const brush = await stroke(false);
    const eraser = await stroke(true);
    return { before, brush, eraser };
  };
  return { width: canvas.width, height: canvas.height, x, y };
}

function stats(values) {
  assert.equal(values.length, rounds);
  assert.ok(values.every(v => Number.isFinite(v) && v >= 0));
  values.sort((a,b) => a-b);
  const quantile = p => +values[Math.ceil(values.length*p)-1].toFixed(2);
  return { p50: quantile(.5), p95: quantile(.95), max: quantile(1) };
}

async function exercise(app, win) {
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const errors = [];
  wc.on('console-message', (_, details) => {
    if (details.level === 'error') errors.push(details.message);
  });
  await win.loadFile(path.join(root, 'dist/index.html'));
  win.show();
  win.focus();
  wc.focus();
  const ready = "document.querySelectorAll('.panel-layers .layer-entry').length === " +
    layers + ' && (' + targets + ')()';
  const deadline = Date.now() + 45000;
  while (!await js(ready)) {
    assert.ok(Date.now() < deadline, 'Missing 4K targets or layers');
    await new Promise(r => setTimeout(r, 120));
  }
  await new Promise(r => setTimeout(r, 1500));
  const stage = await js('(' + benchmark + ')()');
  console.log(JSON.stringify({ root, layers, stage, electron: process.versions.electron,
    acceleration: app.getGPUFeatureStatus() }));
  const pairs = [];
  for (let i = 0; i <= rounds; i++) {
    const pair = await js('window.qaPair()');
    console.log(JSON.stringify({ round: i, ...pair }));
    assert.deepEqual(errors, []);
    assert.ok(pair.brush.pixels > pair.before && pair.eraser.pixels < pair.brush.pixels,
      'Expected brush to add ink and stylus eraser to remove it');
    if (i) pairs.push(pair);
  }
  const ms = {};
  for (const tool of ['brush', 'eraser']) {
    ms[tool] = {};
    for (const event of ['pointerdown', 'pointerup']) {
      const samples = pairs.map(pair => pair[tool][event]);
      ms[tool][event] = {
        dispatch: stats(samples.map(s => s.dispatch)),
        raf2: stats(samples.map(s => s.raf2))
      };
    }
  }
  console.log(JSON.stringify({ result: 'PASS', layers, rounds, warmupPairs: 1, ms }));
}

if (process.versions.electron) electronMain(exercise);
else {
  if (fs.statSync(root).isFile()) {
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(root)).digest('hex');
    console.log(JSON.stringify({ sha256 }));

  }
  launch(__filename).catch(error => { console.error(error); process.exitCode = 1; });
}
