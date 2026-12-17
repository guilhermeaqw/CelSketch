// node scripts/qa-shared-real.cjs  (BASELINE=1 disables shared projection)
// Uses the existing dist and dist-electron. Only desktop services are stubbed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const appRoot = process.env.QA_APP_ROOT ? path.resolve(process.env.QA_APP_ROOT) : root;
// QA_PICK=1 alternates picking artwork and painting, exercising the first band split.
const pick = process.env.QA_PICK === '1';
// QA_ROUNDS repeats the drawing workload in the same document and renderer.
const rounds = Number(process.env.QA_ROUNDS ?? 1);
assert.ok(Number.isSafeInteger(rounds) && rounds > 0, 'QA_ROUNDS must be a positive integer');
const baseline = Boolean(process.env.BASELINE);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-shared-real-'));
  try {
    const file = path.join(profile, 'icon-test65.celsketch');
    fs.copyFileSync(process.argv[2] || path.resolve(root, '../icon-test65.celsketch'), file);
    const extra = Number(process.env.QA_EXTRA_CELS || 0);
    if (extra) {
      assert.ok(Number.isInteger(extra) && extra > 0 && extra <= 500);
      const {unpackProjectPayload,packProjectToZip} = require('../src/utils/projectCodec.ts');
      const project = await unpackProjectPayload({bytes:fs.readFileSync(file)});
      for(let i=0; i<extra; i++) {
        const id='qa-cel-'+i;
        const mark={id, tool:'line', size:2, opacity:1, color:'#112233',
          points:[{x:4,y:4+i,pressure:1},{x:18,y:4+i,pressure:1}]};
        project.layers.push({id, name:id, type:'drawing', visible:true, opacity:1, frames:{1:[mark]}});
      }
      fs.writeFileSync(file,await packProjectToZip(project));
    }
    const env = { ...process.env, QA_SHARED_FILE: file };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawnSync(require('electron'), [__filename, '--user-data-dir=' + profile],
      { env, stdio: 'inherit', timeout: Math.min(120000 * rounds, 0x7fffffff) });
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

// Runs in the editor's main world before its first script.
function setup(disable, noOnion) {
  window.__sharedHits=0;
  if (disable) window.__disableSharedProjection = true;
  localStorage.setItem('celsketch_user_prefs', JSON.stringify({ autoSaveEnabled: false, onionSkin: !noOnion }));
  const hits = () => window.__sharedHits ?? null;
  let regions = 0;
  const clip = CanvasRenderingContext2D.prototype.clip;
  CanvasRenderingContext2D.prototype.clip = function (...args) {
    if (args[0] instanceof Path2D && this.canvas.hasAttribute('data-drawing-canvas')) regions++;
    return clip.apply(this,args);
  };
  let raf, start, last, initial, frames, paints;
  function tick(now) {
    if (last !== undefined) frames.push(now - last);
    last = now;
    raf = requestAnimationFrame(tick);
  }
  window.qaStart = () => {
    regions = 0;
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
      regions, elapsedMs, frames: frames.length, p50:frames[Math.floor(frames.length*.5)],p99:frames[Math.ceil(frames.length*.99)-1], p95FrameMs: frames[Math.ceil(frames.length * .95) - 1] ?? null,
      maxFrameMs: frames.at(-1) ?? null, over50ms: frames.filter(ms => ms > 50).length,
      navigatorPaints: paints.length, firstPaintMs: paints[0] ?? null,
      sharedHits, hitDelta: Number.isFinite(sharedHits) && Number.isFinite(initial)
        ? sharedHits - initial : null
    };
  };
}

const monitorMemory = require('./interaction/monitorMemory.cjs');

async function exercise(win, memory) {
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
      await pause(pick ? 4 : 16);
    }
  }

  await win.loadURL('about:blank');
  wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Page.enable');
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + setup + ')(' + baseline + ',' + Boolean(process.env.QA_NO_ONION) + ')'
  });
  if (process.env.QA_MIRROR) await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + require('./interaction/stageMirror.cjs') + ')()'
  });
  await win.loadFile(path.join(appRoot, 'dist/index.html'));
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
  let initialHits, navigation;
  if (process.env.QA_NO_NAV) {
    assert.equal(await js(`!!document.querySelector('${nav}')`), false);
    await pause(500);
  } else {
    const view = '.menu-btn[data-action="view"]';
    if (!await js(`!!document.querySelector('${nav}')`)) {
      await click(view);
      await click('[role="menu"][aria-label="Exibir"] .dropdown-item > span:first-child', 'Pain\u00e9is');
      await click('[data-panel-toggle="navigator"][aria-checked="false"]');
      await wait("navigator", "!!document.querySelector('.panel-navigator canvas')");
      await click(view);
    }
    await wait('preview', `document.querySelector('${nav}')?.getAttribute('aria-busy') === 'false'`);
    await pause(500);
    initialHits=await js('window.__sharedHits');
    const point = await center(nav);
    const polygon = "document.querySelector('.panel-navigator polygon')?.getAttribute('points')";
    const before = await wait('viewport', polygon);
    await js('window.qaObserve(); window.qaStart()');
    const distance = Math.round(point.width * .18);
    await drag(point, distance, 0, 30);
    await wait('pan', `${polygon} !== ${JSON.stringify(before)}`);
    await drag({ ...point, x: point.x + distance }, -distance, 0, 30);
    navigation = await js('window.qaEnd()');
  }

  for (const type of ['keyDown', 'keyUp']) send({ type, keyCode: 'B' });
  await wait('brush', "document.querySelector('.tool-btn.active')?.title.startsWith('Pincel')");
  const dirty = "!!document.querySelector('.panel-tab.active .scene-name b')";
  assert.equal(await js(dirty), false);
  const { x, y } = await center(stage);
  async function drawRound() {
    await js('window.qaStart()');
    const picked = new Set();
    if (pick) {
      for (let i = 0; i < 18; i++) {
        send({type:'keyDown',keyCode:'D'});
        await pause(20);
        for (const type of ['mouseDown','mouseUp']) {
          send({type, x:x-75+(i%6)*26, y:y-45+i*5, button:'left', clickCount:1});
        }
        await pause(30);
        send({type:'keyUp',keyCode:'D'});
        await pause(50);
        const id = await js("document.querySelector('.layer-entry[data-active=true]')?.dataset.moveLayer");
        if (id) picked.add(id);
        await drag({x:x-70, y:y-50+i*5},300,55,76);
        await pause(65);
      }
      assert.ok(picked.size > 1, 'Choose a project with distinct visible layers near the center');
    } else for (let i = 0; i < 6; i++) {
      await drag({ x: x - 70, y: y - 50 + i * 18 }, 140, 10, 14);
      await pause(350);
    }
    await wait('dirty scene', dirty);
    const drawing = await js('window.qaEnd()');
    return { drawing, picked: picked.size };
  }

  const results = [];
  let last;
  for (let round = 1; round <= rounds; round++) {
    if (rounds > 1) memory.begin();
    last = await drawRound();
    if (rounds > 1) results.push({ round, ...last, ram: memory.end() });
  }
  if (process.env.QA_MIRROR) {
    const comparison = await js('window.stageComparison');
    console.log('Stage mirror',comparison);
    assert.ok(comparison.frames > 0 && comparison.outside === 0);
  }
  console.log(JSON.stringify({
    version: require(path.join(appRoot, 'package.json')).version, scene, wasOn, baseline,
    navigation, ...last, initialHits, peakMiB: memory.peakMiB,
    rounds: rounds > 1 ? results : undefined
  }));
}

if (!process.versions.electron) {
  launch().catch(error => { console.error(error); process.exitCode=1; });
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const file = process.env.QA_SHARED_FILE;
  assert.ok(file, 'Use node scripts/qa-shared-real.cjs');
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  desktop(ipcMain, file);
  app.whenReady().then(() => {
    const win = new BrowserWindow({
      width: pick ? 1900 : 1440, height: pick ? 1040 : 960, useContentSize: true, show: false,
      webPreferences: {
        preload: path.join(appRoot, 'dist-electron/preload.js'), backgroundThrottling: false,
        contextIsolation: true, sandbox: true, nodeIntegration: false
      }
    });
    win.webContents.on('render-process-gone', (_, details) => {
      console.error(details.reason);
      app.exit(1);
    });

    const memory = monitorMemory(app, win.webContents);
    return exercise(win, memory).finally(memory.stop);
  }).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
}
