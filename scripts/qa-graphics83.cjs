// node scripts/qa-graphics83.cjs [--layers=320] [--fixture-only]
// QA_APP_ROOT can point at another existing editor build. No build step.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const JSZip = require('jszip');
const { selectionBytes } = require('./interaction/fixture.cjs');
const { createMeasurement } = require('./interaction/measurement.cjs');
const instrument = require('./interaction/instrument.cjs');
const root = path.resolve(process.env.QA_APP_ROOT || path.join(__dirname, '..'));
const count = Number(process.argv.find(v => v.startsWith('--layers='))?.slice(9) ?? 320);
const dense = Number(process.env.QA_DENSE_WIDTH || 0);
if(dense) assert.ok([3840,7680,10240].includes(dense) && count===13);
else assert.ok(Number.isInteger(count) && count >= 200 && count <= 1000, 'Expected 200–1000 layers');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture() {
  const zip = await JSZip.loadAsync(await selectionBytes(null, count));
  const p = JSON.parse(await zip.file('scene.json').async('string'));
  // Scale the benchmark geometry itself to UHD. Reserve a clear horizontal
  // strip for the deep and shallow picks, independent of the viewport zoom.
  Object.assign(p, { width: 3840, height: 2160, name: 'Graphics 83' });
  const [top, ...rest] = p.layers;
  top.frames[1] = structuredClone(rest[0].frames[1]);
  for (const [i, layer] of p.layers.entries()) {
    for (const [j, stroke] of layer.frames[1].entries()) {
      stroke.id = 'ink-' + i + '-' + j;
      stroke.artLayer = 'LA';
      stroke.size = 8;
      for (const point of stroke.points) {
        point.x *= 2;
        point.y = point.y * 1.6 + (i % 2 ? 432 : 0);
      }
      if (stroke.points.some(pt => Math.abs(pt.y - 1080) < 180)) {
        for (const pt of stroke.points) pt.y = i % 2 ? 1470 + pt.y * .2 : 270 + pt.y * .2;
      }
    }
  }
  function target(layer, x, color) {
    layer.opacity = 1;
    layer.frames[1].push({
      id: 'pick-' + layer.id, tool: 'fill', artLayer: 'LA', size: 1, color, opacity: 1,
      points: [[-120,-100],[120,-100],[120,100],[-120,100]].map(([dx, dy]) =>
        ({ x: x + dx, y: 1080 + dy, pressure: 1 }))
    });
  }
  target(top, 2220, '#18d040');
  target(p.layers.at(-1), 1620, '#e02050');
  const adjustment = process.argv.includes('--post-layer');
  if (adjustment) {
    assert.ok(p.postProcess?.enabled, 'Use --post with --post-layer');
    p.layers.splice(1, 1);
    p.layers.at(-1).background = true;
    top.background = false;
    p.activeLayerId = top.id;
    p.layers.unshift({id:'effects', name:'Post', type:'drawing', adjustment:true, visible:true,
      locked:false, opacity:1, postProcess:p.postProcess, frames:{}});
    delete p.postProcess;
  }
  if (process.argv.includes('--masks')) {
    for (let i=12; i<count-2; i+=32) {
      p.layers[i].maskLayerId = p.layers[i+1].id;
      p.layers[i+2].clippingMask = true;
    }
  }
  if (dense) require('./interaction/densePainting.cjs')(p,dense);
  zip.file('scene.json', JSON.stringify(p));
  const bytes = await zip.generateAsync({ type: 'nodebuffer' });
  const checked = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const scene = JSON.parse(await checked.file('scene.json').async('string'));
  assert.deepEqual([scene.width, scene.height, scene.layers.length], [dense||3840, dense ? dense*9/16 : 2160, count]);
  assert.equal(new Set(scene.layers.map(l => l.id)).size, count);
  assert.ok(scene.layers.slice(adjustment ? 1 : 0).every(l => l.visible && l.frames[1].length >= 3 &&
    l.frames[1].every(s => s.points.length && s.points.every(pt =>
      pt.x >= 0 && pt.x < scene.width && pt.y >= 0 && pt.y < scene.height))));
  const masks = scene.layers.filter(l => l.maskLayerId).length;
  if (process.argv.includes("--masks")) {
    assert.ok(masks > 0 && scene.layers.filter(l => l.clippingMask).length === masks);
    for (const l of scene.layers) if (l.maskLayerId) assert.ok(scene.layers.some(x => x.id === l.maskLayerId));
  }
  console.log(JSON.stringify({ masks, width: scene.width, height: scene.height, layers: count, adjustment, marks: scene.layers.reduce((n,l)=>n+(l.frames[1]?.length||0),0), bytes: bytes.length }));
  return bytes;
}

async function launch(entry=__filename) {
  const bytes = await fixture();
  if (process.argv.includes('--fixture-only')) return;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-graphics83-'));
  try {
    const file = path.join(profile, 'graphics83.celsketch');
    fs.writeFileSync(file, bytes);
    const env = { ...process.env, QA_GRAPHICS83_FILE: file };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawnSync(require('electron'), [entry, '--user-data-dir=' + profile,
      '--layers=' + count, '--pen', '--memory'], { env, stdio: 'inherit', timeout: 240000 });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

// Renderer instrumentation consumed by interaction/measurement.cjs.
function track() {
  const clip = CanvasRenderingContext2D.prototype.clip;
  CanvasRenderingContext2D.prototype.clip = function (...args) {
    if (args[0] instanceof Path2D && this.canvas.hasAttribute('data-drawing-canvas'))
      window.counts.stageTiles = (window.counts.stageTiles || 0) + 1;
    return clip.apply(this,args);
  };
  Object.assign(window, { releases: [], frames: [], events: [], counts: {}, inStroke: [] });
  const proto = CanvasRenderingContext2D.prototype;
  const draw = proto.drawImage;
  proto.drawImage = function (...args) {
    if (args.length === 9 && this.canvas.width === 3840 && this.canvas.height === 2160 &&
        args[0]?.width === 3840 && args[0]?.height === 2160 && args[7]*args[8] < 3840*2160) {
      window.counts.regionalCopies = (window.counts.regionalCopies || 0) + 1;
    }
    window.counts.drawImage = (window.counts.drawImage || 0) + 1;
    return draw.apply(this, args);
  };
  let held = false, previous;
  addEventListener('pointerdown', e => { if (e.pointerId === 91) held = true; }, true);
  addEventListener('pointermove', e => window.events.push(performance.now() - e.timeStamp), true);
  addEventListener('pointerup', e => {
    if (e.pointerId !== 91) return;
    held = false;
    const end = e.timeStamp;
    requestAnimationFrame(() => requestAnimationFrame(() => window.releases.push(performance.now() - end)));
  }, true);
  function frame(t) {
    if (previous !== undefined) {
      window.frames.push(t - previous);
      if (held) window.inStroke.push(t - previous);
    }
    previous = t;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function targets() {
  const c = document.querySelector('[data-drawing-canvas]');
  if (!c?.width || !c.height) return null;
  const r = c.getBoundingClientRect();
  const line = c.getContext('2d').getImageData(0, Math.floor(c.height / 2), c.width, 1).data;
  const found = [[], []];
  for (let i = 0; i < line.length; i += 4) {
    if (line[i] > 180 && line[i+1] < 75 && line[i+2] < 130) found[0].push(i / 4);
    if (line[i+1] > 160 && line[i] < 75 && line[i+2] < 115) found[1].push(i / 4);
  }
  if (found.some(xs => xs.length < 4)) return null;
  return found.map(xs => ({ x: r.left + xs[Math.floor(xs.length / 2)] * r.width / c.width,
    y: r.top + r.height / 2 }));
}

async function pick(point, expected) {
  const c = document.querySelector('[data-drawing-canvas]');
  const active = () => document.querySelector('.panel-layers .layer-entry[data-active=true]')?.dataset.moveLayer;
  if (active() === expected) throw Error('Pick must switch layers');
  const start = performance.now();
  for (const type of ['pointerdown', 'pointerup']) {
    const down = type === 'pointerdown';
    c.dispatchEvent(new PointerEvent(type, { pointerId: 92, pointerType: 'pen', isPrimary: true,
      buttons: down ? 1 : 0, button: 0, pressure: down ? .65 : 0, bubbles: true, cancelable: true,
      clientX: point.x, clientY: point.y }));
  }
  const dispatchMs = performance.now() - start;
  do {
    await new Promise(requestAnimationFrame);
    if (performance.now() - start > 10000) throw Error('D expected ' + expected + ', got ' + active());
  } while (active() !== expected);
  await new Promise(requestAnimationFrame);
  return { expected, dispatchMs, visibleMs: performance.now() - start };
}

async function exercise(app, win) {
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const call = (fn, ...args) => js('(' + fn + ')(...' + JSON.stringify(args) + ')');
  async function wait(code) {
    const start = Date.now();
    while (Date.now() - start < 45000) {
      const value = await js(code);
      if (value) return value;
      await pause(120);
    }
    throw Error('Timeout waiting for ' + code.slice(0, 120));
  }
  const report = { blocks: [] };
  const peaks = {};
  function memory() {
    const snapshot = {};
    for (const m of app.getAppMetrics()) {
      const key = m.pid === wc.getOSProcessId() ? 'renderer' : m.type;
      if (!['renderer', 'GPU', 'Browser'].includes(key)) continue;
      snapshot[key] = Math.round(m.memory.workingSetSize / 1024);
      peaks[key] = Math.max(peaks[key] || 0, snapshot[key]);
    }
    return snapshot;
  }
  const timer = setInterval(memory, 100);
  try {
    const start = performance.now();
    await win.loadFile(path.join(root, 'dist/index.html'));
    win.show();
    win.focus();
    wc.focus();
    await wait("document.querySelectorAll('.panel-layers .layer-entry').length === " + count);
    console.log(JSON.stringify({ acceleration: app.getGPUFeatureStatus() }));
    const points = await wait('(' + targets + ')()');
    console.log(JSON.stringify({ readyMs: performance.now() - start, readyMiB: memory(), points }));
    await pause(1500);
    const { x, y } = await call(instrument, true);
    await call(track);
    const measure = offset => createMeasurement({ app, wc, js, pause, x, y: y + offset, report, save() {} });
    const normal = measure(0);
    await normal.run('idle-before', 0);
    const picks = [];
    const hint = "document.querySelector('.stage-status')?.textContent.includes('D + Clique')";
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'D' });
    try {
      await wait(hint);
      for (let i = 0; i < 8; i++) {
        const expected = i % 2 ? 'background' : 'stress-' + (count - 2);
        picks.push({ ...await call(pick, points[i % 2], expected), workingSetMiB: memory() });
      }
    } finally {
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'D' });
    }
    await wait('!(' + hint + ')');
    console.log(JSON.stringify({ picks }));
    await pause(1200);
    // Keep readbacks out of the timed blocks and avoid retaining PNGs over IPC.
    const pixels = () => call(function fingerprint() {
      const c = document.querySelector('[data-drawing-canvas]');
      const w = Math.min(600, c.width), h = Math.min(400, c.height);
      const bytes = c.getContext('2d').getImageData((c.width-w)>>1, (c.height-h)>>1, w, h).data;
      let hash = 2166136261;
      for (const b of bytes) hash = Math.imul(hash ^ b, 16777619);
      return hash;
    });
    for (const [name, samples, length, offset] of [
      ['short', 300, 15, -65], ['long', 650, 650, 0], ['short-after', 150, 15, 65]
    ]) {
      const before = await pixels();
      await measure(offset).run(name, samples, length);
      assert.ok(await pixels() !== before, name + ' did not change the stage');
    }
    await normal.run('idle-after', 0);
    console.log(JSON.stringify({ result: 'PASS', layers: count, peakWorkingSetMiB: peaks,
      finalMiB: memory(), timingArrays: ['count', 'p50_ms', 'p95_ms', 'max_ms'] }));
  } finally {
    clearInterval(timer);
  }
}

function electronMain(run=exercise, offscreen=false) {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const filePath = process.env.QA_GRAPHICS83_FILE;
  assert.ok(filePath, 'Use node scripts/qa-graphics83.cjs');
  const version = require(path.join(root, 'package.json')).version;
  require('./bench-shell.cjs').registerBenchmarkShell(ipcMain, version);
  ipcMain.removeHandler('file:getLaunchFile');
  ipcMain.handle('file:getLaunchFile', () => filePath);
  ipcMain.handle('file:openProjectByPath', (_, request) => {
    assert.equal(request.filePath, filePath);
    return { filePath, bytes: fs.readFileSync(filePath) };
  });
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  app.commandLine.appendSwitch('enable-precise-memory-info');
  if (process.env.QA_CPU_ONLY === '1') app.disableHardwareAcceleration();
  if (process.env.QA_FOREGROUND === '1') {
    app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
    app.commandLine.appendSwitch('disable-renderer-backgrounding');
    app.commandLine.appendSwitch('disable-background-timer-throttling');
  }
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1600, height: 960, useContentSize: true, show: false,
      webPreferences: { offscreen, preload: path.join(root, 'dist-electron/preload.js'), contextIsolation: true,
        sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
    win.webContents.on('render-process-gone', (_, d) => { console.error(d.reason); app.exit(1); });
    console.log(JSON.stringify({ version }));
    if(offscreen){ win.webContents.setFrameRate(60); win.webContents.on('paint',()=>{}); }
    await run(app, win);
  }).then(() => app.exit(0), e => { console.error(e); app.exit(1); });
}

module.exports = { launch, electronMain, targets, pick };
if (require.main !== module) return;
if (process.versions.electron) electronMain();
else launch().catch(e => { console.error(e); process.exitCode = 1; });
