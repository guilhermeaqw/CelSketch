// node scripts/qa-post75.cjs on|off [project.celsketch]
// QA_APP_ROOT points to the installation containing dist and dist-electron.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const appRoot = process.env.QA_APP_ROOT ? path.resolve(process.env.QA_APP_ROOT) : root;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function prepare(bytes, enabled) {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
    ? await require('jszip').loadAsync(bytes) : null;
  const scene = JSON.parse(zip ? await zip.file('scene.json').async('string') : bytes.toString('utf8'));
  const settings = scene.postProcess || {};
  const effects = ['bloomIntensity', 'chromaticAberration', 'vignette', 'motionBlur', 'filmGrain'];
  // Same effect values in both copies. Use Anime Bloom for neutral projects.
  if (!effects.some(key => settings[key] > 0)) {
    Object.assign(settings, {
      bloomIntensity: 55, bloomRadius: 18, bloomThreshold: 170,
      chromaticAberration: 1.5, vignette: 22, motionBlur: 0, motionBlurAngle: 0, filmGrain: 6
    });
  }
  scene.postProcess = { ...settings, enabled };
  if(process.env.QA_PIXELS)scene.postProcess.filmGrain=0;
  const json = JSON.stringify(scene);
  if (zip) zip.file('scene.json', json, { compression: 'DEFLATE' });
  return {
    payload: zip ? await zip.generateAsync({ type: 'nodebuffer' }) : Buffer.from(json),
    post: scene.postProcess
  };
}

async function launch() {
  const [mode, project = path.resolve(root, '../icon-test65.celsketch')] = process.argv.slice(2);
  assert.ok(['on', 'off'].includes(mode), 'Usage: node scripts/qa-post75.cjs on|off [project]');
  const { payload, post } = await prepare(fs.readFileSync(project), mode === 'on');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-post75-'));
  try {
    const file = path.join(profile, path.basename(project));
    fs.writeFileSync(file, payload, { flag: 'wx' });
    const env = { ...process.env, QA_POST_FILE: file, QA_POST_SETTINGS: JSON.stringify(post) };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawnSync(require('electron'), [__filename, '--user-data-dir=' + profile],
      { env, stdio: 'inherit', timeout: 120000 });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

function desktop(ipcMain, file) {
  const version = require(path.join(appRoot,'package.json')).version;
  for (const [channel, value] of Object.entries({
    'file:getLaunchFile': file, 'file:listRecoveries': [], 'file:checkRecovery': { exists: false },
    'app:getInfo': { version, installMode: 'installed', platform: process.platform, editorOpen: false },
    'launcher:takeAction': null, 'launcher:getPrefs': { autoLaunchIfUpToDate: false },
    'updater:check': { updateAvailable: false }, 'updater:getLastCheck': null,
    'window:setDirty': null, 'system:listFonts': ['Segoe UI', 'Arial'],
    'ref:setBoardState': { ok: true }, 'ref:getBoardState': null, 'file:autoSave': { ok: true }
  })) ipcMain.handle(channel, () => value);
  ipcMain.handle('file:openProjectByPath', (_, { filePath }) => {
    assert.equal(filePath, file);
    return { filePath, bytes: fs.readFileSync(file) };
  });
}

function setup() {
  localStorage.setItem('celsketch_user_prefs', JSON.stringify({ autoSaveEnabled: false }));
  const events = new WeakMap();
  let stroke, raf, last;
  function sample(now) {
    const phase = stroke.up ? stroke.after : stroke.during;
    phase.frames.push(now - last);
    if (stroke.up && phase.frames.length === 1) stroke.firstRafMs = now - stroke.up.at;
    last = now;
    raf = requestAnimationFrame(() => sample(performance.now()));
  }
  function capture(e) {
    if (!stroke || !e.isTrusted) return;
    const at = performance.now();
    const entry = { at, queueMs: at - e.timeStamp, dispatchMs: null };
    if (e.type === 'pointerdown') {
      if (!e.target.matches?.('canvas[data-drawing-canvas]')) return;
      stroke.down = entry;
      stroke.id = e.pointerId;
      last = at;
      raf = requestAnimationFrame(() => sample(performance.now()));
    } else {
      if (!stroke.down || stroke.id !== e.pointerId) return;
      if (e.type === 'pointerup') stroke.up = entry;
      else (stroke.up ? stroke.after : stroke.during).moves.push(entry);
    }
    events.set(e, entry);
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
    window.addEventListener(type, capture, true);
    window.addEventListener(type, e => {
      const entry = events.get(e);
      if (entry) entry.dispatchMs = performance.now() - entry.at;
    });
  }
  window.qaBegin = () => {
    stroke = { during: { moves: [], frames: [] }, after: { moves: [], frames: [] } };
  };
  window.qaReady = () => !!stroke?.up && stroke.after.frames.length >= 2 &&
    performance.now() - stroke.up.at >= 750;
  window.qaFinish = () => {
    cancelAnimationFrame(raf);
    const result = stroke;
    stroke = null;
    return result;
  };
}

function stats(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(sorted.length * p) - 1] ?? null;
  return { n: sorted.length, p50: percentile(.5), p95: percentile(.95), max: percentile(1) };
}

function summarize(strokes) {
  function phase(key) {
    const moves = strokes.flatMap(s => s[key].moves);
    const gaps = strokes.flatMap(s => {
      let last = key === 'during' ? s.down.at : s.up.at;
      return s[key].moves.map(move => {
        const gap = move.at - last;
        last = move.at;
        return gap;
      });
    });
    return {
      moveGapMs: stats(gaps), queueMs: stats(moves.map(m => m.queueMs)),
      dispatchMs: stats(moves.map(m => m.dispatchMs)),
      frameGapMs: stats(strokes.flatMap(s => s[key].frames))
    };
  }
  return {
    during: phase('during'), after: phase('after'),
    releases: strokes.map(s => ({
      strokeMs: s.up.at - s.down.at, upQueueMs: s.up.queueMs, upDispatchMs: s.up.dispatchMs,
      firstRafMs: s.firstRafMs, nextFrameMs: s.firstRafMs + s.after.frames[1],
      firstHoverMs: s.after.moves[0].at - s.up.at
    }))
  };
}

async function exercise(win) {
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const send = event => wc.sendInputEvent(event);
  const stage = 'canvas[data-drawing-canvas]';
  async function wait(label, code) {
    const end = Date.now() + 30000;
    do {
      const value = await js(code);
      if (value) return value;
      await pause(40);
    } while (Date.now() < end);
    throw Error('Timeout: ' + label);
  }
  function center(selector, text = '') {
    return wait(text || selector, `(() => {
      for (const el of document.querySelectorAll(${JSON.stringify(selector)})) {
        const text = ${JSON.stringify(text)};
        if (text && el.textContent.trim() !== text) continue;
        const r = el.getBoundingClientRect();
        const x = Math.round(r.left + r.width / 2);
        const y = Math.round(r.top + r.height / 2);
        if (el.contains(document.elementFromPoint(x, y))) return { x, y, width: r.width };
      }
    })()`);
  }
  await win.loadURL('about:blank');
  wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Page.enable');
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + setup + ')()'
  });
  await win.loadFile(path.join(appRoot, 'dist/index.html'));
  wc.debugger.detach();
  win.show();
  win.focus();
  const scene = await wait('project', "document.querySelector('.panel-tab.active .scene-name span')?.textContent");
  await center(stage);
  await pause(1000);
  if(process.env.QA_PIXELS) {
    await pause(1200);
    const image = await js(`(() => {
      const c=document.querySelector('canvas[data-drawing-canvas]');
      return c.toDataURL('image/png').split(',')[1];
    })()`);
    fs.writeFileSync(process.env.QA_PIXELS,Buffer.from(image,'base64'));
    return;
  }
  for (const type of ['keyDown', 'keyUp']) send({ type, keyCode: 'B' });
  await wait('brush', "document.querySelector('.tool-btn.active')?.title.startsWith('Pincel')");
  const dirty = "!!document.querySelector('.panel-tab.active .scene-name b')";
  assert.equal(await js(dirty), false);
  const { x, y } = await center(stage);
  const strokes = [];
  for (let i = 0; i < 6; i++) {
    await js('window.qaBegin()');
    const row = y - 50 + i * 18;
    send({ type: 'mouseDown', x: x - 80, y: row, button: 'left', clickCount: 1 });
    for (let step = 1; step <= 20; step++) {
      await pause(16);
      send({ type: 'mouseMove', x: x - 80 + step * 8, y: row,
        button: 'left', modifiers: ['leftButtonDown'] });
    }
    await pause(16);
    send({ type: 'mouseUp', x: x + 80, y: row, button: 'left', clickCount: 1 });
    // Keep sending input independently of renderer stalls after release.
    for (let step = 1; step <= 30; step++) {
      await pause(16);
      send({ type: 'mouseMove', x: x + 80 - step * 2, y: row });
    }
    await wait('release and animation frames', 'window.qaReady()');
    const stroke = await js('window.qaFinish()');
    assert.ok(stroke.during.moves.length && stroke.after.moves.length, 'Missing pointer moves');
    strokes.push(stroke);
    if (!i) await wait('dirty scene', dirty);
  }
  console.log(JSON.stringify({
    version: require(path.join(appRoot, 'package.json')).version, scene,
    post: JSON.parse(process.env.QA_POST_SETTINGS), peakMiB: global.peakMiB, ...summarize(strokes)
  }));
}

if (!process.versions.electron) {
  launch().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const file = process.env.QA_POST_FILE;
  assert.ok(file, 'Use node scripts/qa-post75.cjs');
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  desktop(ipcMain, file);
  app.whenReady().then(() => {
    const win = new BrowserWindow({
      width: 1440, height: 960, useContentSize: true, show: false,
      webPreferences: {
        preload: path.join(appRoot, 'dist-electron/preload.js'), backgroundThrottling: false,
        contextIsolation: true, sandbox: true, nodeIntegration: false
      }
    });
    win.webContents.on('render-process-gone', (_, details) => {
      console.error(details.reason);
      app.exit(1);
    });

    global.peakMiB=0;
    const interval=setInterval(()=>{
      const sample=app.getAppMetrics().find(p=>p.pid===win.webContents.getOSProcessId());
      if(sample)global.peakMiB=Math.max(global.peakMiB,sample.memory.workingSetSize/1024);
    },50);
    return exercise(win).finally(()=>clearInterval(interval));
  }).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
}
