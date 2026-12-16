// node scripts/qa-nav75.cjs [all|closed|frozen|normal] [project.celsketch]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const appRoot = process.env.QA_APP_ROOT ? path.resolve(process.env.QA_APP_ROOT) : root;
const baseline = Boolean(process.env.BASELINE);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));


const modes = ['closed', 'frozen', 'normal'];

// Instrument a disposable renderer copy. Gate only the preview subscriber,
// leaving React, panel layout, viewport overlay and the initial image intact.
function instrument(dist) {
  const assets = path.join(dist, 'assets');
  const files = fs.readdirSync(assets).filter(f => /^NavigatorPanel-.*\.js$/.test(f));
  assert.equal(files.length, 1, 'Expected one NavigatorPanel chunk');
  const file = path.join(assets, files[0]);
  const code = fs.readFileSync(file, 'utf8');
  const subscription = /\.subscribe\(\(([\w$]+),([\w$]+)\)=>\{(?=\(?\1\.isPlaying!==\2\.isPlaying)/g;
  assert.equal([...code.matchAll(subscription)].length, 1, 'Unknown Navigator preview subscriber');
  fs.writeFileSync(file, code.replace(subscription, match =>
    match + 'if(window.__qaFreezeNav)return;'));
  return files[0];
}

function launch() {
  const [mode = 'all', project = path.resolve(root, '../icon-test65.celsketch')] = process.argv.slice(2);
  assert.ok(mode === 'all' || modes.includes(mode), 'Use all, closed, frozen or normal');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-nav75-'));
  try {
    const dist = path.join(temp, 'dist');
    fs.cpSync(path.join(appRoot, 'dist'), dist, { recursive: true });
    const chunk = instrument(dist);
    for (const current of mode === 'all' ? modes : [mode]) {
      const profile = path.join(temp, current);
      fs.mkdirSync(profile);
      const file = path.join(profile, path.basename(project));
      fs.copyFileSync(project, file);
      const env = { ...process.env, QA_SHARED_FILE: file, QA_NAV_MODE: current,
        QA_NAV_DIST: dist, QA_NAV_CHUNK: chunk };
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawnSync(require('electron'), [__filename, '--user-data-dir=' + profile],
        { env, stdio: 'inherit', timeout: 60000 });
      if (child.error) throw child.error;
      assert.equal(child.status, 0, current + ' failed');
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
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

// Runs in the editor's main world before its first script.
function setup(disable, noOnion) {
  window.__sharedHits=0;
  if (disable) window.__disableSharedProjection = true;
  localStorage.setItem('celsketch_user_prefs', JSON.stringify({ autoSaveEnabled: false, onionSkin: !noOnion }));
  const hits = () => window.__sharedHits ?? null;
  let raf, start, last, initial, frames, paints;
  const releases = [];
  let pointer;
  window.addEventListener('pointerdown', event => {
    if (start && event.isTrusted && event.target.matches?.('canvas[data-drawing-canvas]')) {
      pointer = event.pointerId;
    }
  }, true);
  window.addEventListener('pointerup', event => {
    if (!event.isTrusted || pointer !== event.pointerId) return;
    pointer = undefined;
    const at = performance.now();
    requestAnimationFrame(() => releases.push(performance.now() - at));
  }, true);
  function tick(now) {
    if (last !== undefined) frames.push(now - last);
    last = now;
    raf = requestAnimationFrame(tick);
  }
  window.qaStart = () => {
    frames = [];
    paints = [];
    last = undefined;
    initial = structuredClone(hits());
    start = performance.now();
    raf = requestAnimationFrame(tick);
  };
  window.qaObserve = () => {
    const ctx = document.querySelector('.panel-navigator canvas').getContext('2d');
    for (const key of ['drawImage', 'putImageData']) {
      const original = ctx[key];
      ctx[key] = function (...args) {
        const result = original.apply(this, args);
        paints.push(performance.now() - start);
        return result;
      };
    }
  };
  window.qaEnd = () => {
    cancelAnimationFrame(raf);
    const elapsedMs = performance.now() - start;
    const sharedHits = hits();
    frames.sort((a, b) => a - b);
    return {
      elapsedMs, releases, frames: frames.length, p50:frames[Math.floor(frames.length*.5)],p99:frames[Math.ceil(frames.length*.99)-1], p95FrameMs: frames[Math.ceil(frames.length * .95) - 1] ?? null,
      maxFrameMs: frames.at(-1) ?? null, over50ms: frames.filter(ms => ms > 50).length,
      navigatorPaints: paints.length, firstPaintMs: paints[0] ?? null,
      sharedHits, hitDelta: Number.isFinite(sharedHits) && Number.isFinite(initial)
        ? sharedHits - initial : null
    };
  };
}

async function exercise(win) {
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const send = event => wc.sendInputEvent(event);
  const stage = 'canvas[data-drawing-canvas]';
  const nav = '.panel-navigator canvas';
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
  async function click(selector, text) {
    const { x, y } = await center(selector, text);
    for (const type of ['mouseDown', 'mouseUp']) send({ type, button: 'left', clickCount: 1, x, y });
  }
  async function drag(point, dx, dy, steps) {
    for (let i = 0; i <= steps + 1; i++) {
      const end = i > steps;
      const t = Math.min(i / steps, 1);
      send({
        type: end ? 'mouseUp' : i ? 'mouseMove' : 'mouseDown',
        x: Math.round(point.x + dx * t), y: Math.round(point.y + dy * t),
        button: 'left', clickCount: 1, modifiers: end ? [] : ['leftButtonDown']
      });
      await pause(16);
    }
  }

  await win.loadURL('about:blank');
  wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Page.enable');
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + setup + ')(' + baseline + ',' + Boolean(process.env.QA_NO_ONION) + ')'
  });
  await win.loadFile(path.join(process.env.QA_NAV_DIST, 'index.html'));
  wc.debugger.detach();
  win.show();
  win.focus();
  assert.equal(await js('!!window.__disableSharedProjection'), baseline);
  const scene = await wait('project', "document.querySelector('.panel-tab.active .scene-name span')?.textContent");
  await center(stage);
  const onion = 'button[title^="Onion Skin:"]';
  const wasOn = await js(`document.querySelector('${onion}')?.getAttribute('aria-pressed')`);
  if (process.env.QA_NO_ONION && wasOn==='true') {
    await js(`document.querySelector('${onion}').click()`);
    await wait('onion off',`document.querySelector('${onion}')?.getAttribute('aria-pressed')==='false'`);
  }
  const mode = process.env.QA_NAV_MODE;
  const view = '.menu-btn[data-action="view"]';
  assert.equal(await js(`!!document.querySelector('${nav}')`), false);
  if (mode !== 'closed') {
    await click(view);
    await click('[role="menu"][aria-label="Exibir"] .dropdown-item > span:first-child', 'Pain\u00e9is');
    await click('[data-panel-toggle="navigator"][aria-checked="false"]');
    await wait("navigator", "!!document.querySelector('.panel-navigator canvas')");
    await click(view);
    await wait('preview', `document.querySelector('${nav}')?.getAttribute('aria-busy') === 'false'`);
    await center(nav);
  }
  await pause(800);
  if (mode !== 'closed') await js('window.qaObserve()');
  await js('window.__qaFreezeNav = ' + (mode === 'frozen'));
  for (const type of ['keyDown', 'keyUp']) send({ type, keyCode: 'B' });
  await wait('brush', "document.querySelector('.tool-btn.active')?.title.startsWith('Pincel')");
  const dirty = "!!document.querySelector('.panel-tab.active .scene-name b')";
  assert.equal(await js(dirty), false);
  const { x, y } = await center(stage);
  await js('window.qaStart()');
  for (let i = 0; i < 6; i++) {
    await drag({ x: x - 70, y: y - 50 + i * 18 }, 140, 10, 14);
    await pause(350);
  }
  await wait('dirty scene', dirty);
  const drawing = await js('window.qaEnd()');
  assert.equal(await js(`!!document.querySelector('${nav}')`), mode !== 'closed');
  assert.equal(drawing.releases.length, 6);
  assert.equal(drawing.navigatorPaints > 0, mode === 'normal', 'Unexpected preview activity');
  console.log(JSON.stringify({ version: require(path.join(appRoot,'package.json')).version,
    chunk: process.env.QA_NAV_CHUNK, scene, mode, wasOn, baseline, drawing, peakMiB: global.peakMiB }));
}

if (!process.versions.electron) {
  launch();
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const file = process.env.QA_SHARED_FILE;
  assert.ok(file, 'Use node scripts/qa-nav75.cjs');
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
