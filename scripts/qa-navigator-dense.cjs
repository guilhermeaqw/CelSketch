// node scripts/qa-navigator-dense.cjs [--smoke] [--fixture-only | --compare | --compare=OTHER_APP_ROOT]
// QA_APP_ROOT selects an existing build. --compare alone disables shared projection
// for the second run. A second build instead checks exact RGBA parity (exit 1 on drift).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parseArgs } = require('node:util');
const root = path.resolve(process.env.QA_APP_ROOT || path.join(__dirname, '..'));

// qa-graphics83 reads these at import time. densePainting supplies both masks.
process.env.QA_DENSE_WIDTH = '7680';
process.env.QA_FOREGROUND = '1';

// Exercise the same renderer and IPC on a small project without allocating 8K surfaces.
async function smokeLaunch() {
  const { selectionBytes } = require('./interaction/fixture.cjs');
  const zip = await require('jszip').loadAsync(await selectionBytes(null, 13));
  const scene = JSON.parse(await zip.file('scene.json').async('string'));
  scene.layers[0].frames[1] = scene.layers[1].frames[1];
  for (const layer of scene.layers) layer.frames[1][0].artLayer = 'LA';
  require('./interaction/densePainting.cjs')(scene, 640);
  for (const layer of scene.layers) layer.frames[1].length = 3;
  zip.file('scene.json', JSON.stringify(scene));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-nav-smoke-'));
  try {
    const file = path.join(profile, 'smoke.celsketch');
    fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
    const env = { ...process.env, QA_GRAPHICS83_FILE: file };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = require('node:child_process').spawnSync(require('electron'),
      [__filename, '--user-data-dir=' + profile, '--layers=13', '--smoke'],
      { stdio: 'inherit', env, timeout: 90000, windowsHide: true });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2).map(arg => arg === '--compare' ? '--compare=' : arg),
    options: { 'fixture-only': { type: 'boolean' }, smoke: { type: 'boolean' }, compare: { type: 'string' } }
  });
  const compare = values.compare;
  assert.ok(!values['fixture-only'] || (!values.smoke && compare === undefined), 'Use --fixture-only alone');
  if (!values['fixture-only']) {
    for (const build of [root, ...(compare ? [path.resolve(compare)] : [])]) {
      fs.accessSync(build);
      if (!build.endsWith('.asar')) {
        for (const file of ['package.json', 'dist/index.html', 'dist-electron/preload.js'])
          fs.accessSync(path.join(build, file));
      }
    }
  }
  process.argv.push('--layers=13', '--masks');
  const launch = values.smoke ? smokeLaunch : require('./qa-graphics83.cjs').launch;
  const dir = compare === undefined ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'cs-nav-'));
  try {
    process.env.QA_NAV_PIXELS = dir ? path.join(dir, 'preview.json') : '';
    process.env.QA_NAV_RUN = 'current';
    await launch(__filename);
    if (process.exitCode || !dir) return;
    // launch spawns synchronously, with a new temporary user profile on each run.
    process.env.QA_NAV_RUN = compare ? 'other-build' : 'unshared';
    process.env.QA_APP_ROOT = compare ? path.resolve(compare) : root;
    await launch(__filename);
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

// Same menu and completion signal as interaction/navigator.cjs. Only DOM clicks.
async function prepare(disableSharing, dimensions) {
  const find = selector => document.querySelector(selector);
  async function wait(label, check) {
    const end = performance.now() + 60000;
    do {
      const value = check();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 80));
    } while (performance.now() < end);
    throw Error('Timeout waiting for ' + label);
  }
  await wait(dimensions + ' project', () => find('.scene-title')?.textContent.includes(dimensions) &&
    document.querySelectorAll('.panel-layers .layer-entry').length === 13 &&
    find('canvas[data-drawing-canvas]')?.clientWidth);
  await document.fonts.ready;
  await new Promise(resolve => setTimeout(resolve, 1500));
  if (find('.panel-navigator canvas')) throw Error('Expected a closed Navigator');
  find('.menu-btn[data-action="view"]').click();
  const panels = await wait('Painéis', () => [...document.querySelectorAll('.dropdown-item')]
    .find(button => button.innerText.trim().startsWith('Painéis')));
  panels.click();
  await wait('Navigator toggle', () => find('[data-panel-toggle=navigator][aria-checked=false]'));
  window.__disableSharedProjection = disableSharing;
  window.__sharedHits = 0;
}

async function openNavigator() {
  const toggle = document.querySelector('[data-panel-toggle=navigator][aria-checked=false]');
  if (!toggle) throw Error('Navigator unavailable');
  const start = performance.now();
  let last = start, mountMs, peakFrameMs = 0, frames = 0;
  toggle.click();
  const dispatchMs = performance.now() - start;
  do {
    await new Promise(requestAnimationFrame);
    const now = performance.now();
    frames++;
    peakFrameMs = Math.max(peakFrameMs, now - last);
    last = now;
    const c = document.querySelector('.panel-navigator canvas');
    if (!c?.clientWidth || !c.clientHeight) continue;
    mountMs ??= now - start;
    if (c.getAttribute('aria-busy') === 'false' && c.width && c.height &&
        (c.width !== 300 || c.height !== 150)) {
      return { dispatchMs, mountMs, completeMs: now - start, peakFrameMs, frames,
        width: c.width, height: c.height, sharedHits: window.__sharedHits };
    }
  } while (last - start < 90000);
  throw Error('Navigator did not finish (mountMs=' + mountMs + ')');
}

function readPreview(width, height) {
  const canvas = document.querySelector('.panel-navigator canvas[aria-busy=false]');
  if (canvas?.width !== width || canvas.height !== height) throw Error('Preview changed');
  const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const pixels = new Uint32Array(rgba.buffer);
  if (!pixels.some(value => value !== pixels[0])) throw Error('Blank or uniform preview');
  return rgba.buffer;
}

function comparePixels(current, other) {
  const a = Buffer.from(current.rgba, 'base64'), b = Buffer.from(other.rgba, 'base64');
  assert.deepEqual([other.width, other.height, b.length], [current.width, current.height, a.length]);
  let changedPixels = 0, maxChannelDelta = 0, total = 0, over2 = 0;
  for (let i = 0; i < a.length; i += 4) {
    let delta = 0;
    for (let j = i; j < i + 4; j++) {
      const diff = Math.abs(a[j] - b[j]);
      delta = Math.max(delta, diff);
      total += diff;
    }
    if (delta) changedPixels++;
    if (delta > 2) over2++;
    maxChannelDelta = Math.max(maxChannelDelta, delta);
  }
  return { pixels: a.length / 4, changedPixels, over2, maxChannelDelta, meanAbsDelta: total / a.length };
}

function workingSet(app, wc) {
  const pid = wc.getOSProcessId();
  const peak = {};
  let samples = 0;
  function sample() {
    const sizes = {};
    for (const m of app.getAppMetrics()) {
      const key = m.pid === pid ? 'renderer' : m.type;
      if (!['renderer', 'GPU', 'Browser'].includes(key)) continue;
      sizes[key] = m.memory.workingSetSize / 1024;
      peak[key] = Math.max(peak[key] || 0, sizes[key]);
    }
    samples++;
    return sizes;
  }
  const start = sample();
  const timer = setInterval(sample, 25);
  return () => {
    clearInterval(timer);
    const end = sample();
    assert.ok(start.renderer && end.renderer, 'Missing renderer memory metrics');
    return { start, peak, end, rendererRise: peak.renderer - start.renderer, samples };
  };
}

async function frameInterval() {
  const tick = () => new Promise(requestAnimationFrame);
  await tick();
  const before = performance.now();
  for (let i = 0; i < 3; i++) await tick();
  return (performance.now() - before) / 3;
}

async function exercise(app, win) {
  // electronMain constructs the window with show:false and backgroundThrottling:false.
  win.setFocusable(false);
  win.setIgnoreMouseEvents(true);
  win.setSkipTaskbar(true);
  win.setOpacity(0);
  assert.ok(!win.isVisible() && !win.isFocused() && !win.isFocusable());
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  const call = (fn, ...args) => wc.executeJavaScript('(' + fn + ')(...' + JSON.stringify(args) + ')');
  const run = process.env.QA_NAV_RUN;
  const file = process.env.QA_NAV_PIXELS;
  await win.loadFile(path.join(root, 'dist/index.html'));
  // On Windows, even backgroundThrottling:false may leave hidden rAF at 1 Hz.
  // Never activate the window or map it unless fully transparent and non-focusable.
  if (process.platform === 'win32') {
    assert.ok(win.getOpacity() === 0 && !win.isFocusable());
    win.showInactive();
  }
  const dimensions = process.argv.includes('--smoke') ? '640×360' : '7680×4320';
  await call(prepare, run === 'unshared', dimensions);
  const idleFrameMs = await call(frameInterval);
  assert.ok(idleFrameMs < 250, 'Frame throttling detected: ' + idleFrameMs + ' ms');

  const { ipcMain } = require('electron');
  let composition = null;
  function diagnostic(event, name, values) {
    if (event.sender !== wc || name !== 'navigator') return;
    const [id, wallMs, busyMs, peakSliceMs, slices, width, height, pausedMs, mode] = values;
    if (mode === 0) composition = { id, wallMs, busyMs, peakSliceMs, slices, width, height, pausedMs };
  }
  ipcMain.on('log:diagnostic', diagnostic);
  const stop = workingSet(app, wc);
  let timing, workingSetMiB;
  try {
    timing = await call(openNavigator);
  } finally {
    workingSetMiB = stop();
    ipcMain.off('log:diagnostic', diagnostic);
  }
  // Read back the entire canvas only after closing both measurement windows.
  const bytes = Buffer.from(await call(readPreview, timing.width, timing.height));
  assert.equal(bytes.length, timing.width * timing.height * 4);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const gpu = app.getGPUFeatureStatus();
  const report = { run, root, dimensions, electron: process.versions.electron,
    canvas: gpu.canvas ?? gpu['2d_canvas'], compositing: gpu.gpu_compositing,
    opacity: win.getOpacity(), focused: win.isFocused(), focusable: win.isFocusable(),
    idleFrameMs, timing, composition, workingSetMiB, sha256 };
  console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(3) : v));
  assert.ok((!win.isVisible() || win.getOpacity() === 0) && !win.isFocused());
  win.hide();
  if (!file) return;
  const preview = { width: timing.width, height: timing.height, rgba: bytes.toString('base64'),
    sharedHits: timing.sharedHits };
  if (run === 'current') {
    fs.writeFileSync(file, JSON.stringify(preview), { flag: 'wx' });
    return;
  }
  const first = JSON.parse(fs.readFileSync(file, 'utf8'));
  const comparison = comparePixels(first, preview);
  console.log(JSON.stringify({ comparison, currentSharedHits: first.sharedHits, otherSharedHits: timing.sharedHits }));
  if (run === 'other-build') assert.equal(comparison.changedPixels, 0, 'Preview RGBA mismatch');
  else {
    assert.equal(timing.sharedHits, 0, 'Projection still shared');
    if (!first.sharedHits) console.warn('No shared hits in either run. Paths may be identical.');
  }
}

if (process.versions.electron) {
  // Keep startup errors out of Electron's native error dialog.
  process.on('uncaughtException', error => { console.error(error); require('electron').app.exit(1); });
  require('./qa-graphics83.cjs').electronMain(exercise);
} else main().catch(error => { console.error(error); process.exitCode = 1; });
