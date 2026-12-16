// .\node_modules\.bin\electron.cmd scripts\qa-autosave74.cjs
// Uses existing dist + dist-electron; no production main process or user projects.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cs-autosave74-'));
for (const key of ['userData', 'sessionData', 'crashDumps']) app.setPath(key, profile);
const root = path.resolve(__dirname, '..');
const version = require('../package.json').version;
const scene = { name: 'QA_Autosave74', width: 800, height: 600,
  workspace: 'illustration', frames: 1, fps: 24 };
const file = path.join(profile, scene.name + '.celsketch');
const saves = [];
let win, reopening = false, opened = false, failure;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const js = code => win.webContents.executeJavaScript(code);

for (const [key, value] of Object.entries({
  'file:listRecoveries': [], 'file:checkRecovery': { exists: false },
  'app:getInfo': { version, installMode: 'installed', platform: process.platform, editorOpen: false },
  'launcher:getPrefs': { autoLaunchIfUpToDate: false },
  'updater:check': { updateAvailable: false, currentVersion: version, latestVersion: version },
  'updater:getLastCheck': null, 'window:setDirty': null, 'system:listFonts': ['Arial'],
  'ref:setBoardState': { ok: true }, 'ref:getBoardState': null
})) ipcMain.handle(key, () => value);

ipcMain.handle('launcher:takeAction', () => reopening ? null : scene);
ipcMain.handle('file:getLaunchFile', () => reopening ? file : null);
ipcMain.handle('file:openProjectByPath', (_, { filePath }) => {
  assert.ok(reopening && filePath === file);
  opened = true;
  return { filePath, bytes: saves[1].bytes };
});
ipcMain.handle('file:autoSave', (event, data) => {
  try {
    assert.equal(event.sender, win.webContents);
    assert.ok(!reopening && saves.length < 2, 'Unexpected autosave');
    assert.equal(data.name, scene.name);
    assert.ok(data.sceneId && !data.currentPath);
    assert.ok(data.content instanceof Uint8Array, 'Expected binary IPC content');
    saves.push({ time: performance.now(), id: data.sceneId, bytes: Buffer.from(data.content) });
    return { ok: true, savedToProject: false };
  } catch (error) {
    failure = error;
    return { ok: false, error: error.message };
  }
});

// Main world, before editor startup. Observe real time and the projectPack protocol.
function observe(name) {
  localStorage.setItem('celsketch_user_prefs', JSON.stringify({
    autoSaveEnabled: true, autoSaveIntervalSec: 5
  }));
  const results = window.qaPacked = [];
  const interval = window.setInterval;
  let latest;
  window.setInterval = function (fn, delay, ...args) {
    if (delay !== 5000 || typeof fn !== 'function') return interval.call(window, fn, delay, ...args);
    let tick = 0;
    const id = interval.call(window, function (...values) {
      latest = { id, tick: ++tick, time: performance.now() };
      return fn.apply(this, values);
    }, delay, ...args);
    return id;
  };
  window.Worker = new Proxy(window.Worker, {
    construct(Target, args, newTarget) {
      const worker = Reflect.construct(Target, args, newTarget);
      const post = worker.postMessage;
      let trigger, count, layers = 0;
      worker.postMessage = function (message, ...rest) {
        if (message?.header?.name === name) trigger = latest;
        if (trigger && Array.isArray(message?.layers)) layers += message.layers.length;
        if (trigger && Number.isInteger(message?.count)) count = message.count;
        return post.call(this, message, ...rest);
      };
      worker.addEventListener('message', ({ data }) => {
        if (trigger) results.push({
          trigger, layers, count, worker: String(args[0]).split('/').pop(),
          bytes: data instanceof Uint8Array ? Array.from(data) : null
        });
      });
      return worker;
    }
  });
}

async function wait(label, predicate, timeout = 15000) {
  console.log('Waiting for',label);
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    if (failure) throw failure;
    if (await predicate()) return;
    await pause(50);
  }
  throw Error('Timeout: ' + label);
}

async function launch() {
  win = new BrowserWindow({
    width: 1440, height: 960, show: false,
    webPreferences: { preload: path.join(root, 'dist-electron/preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  const wc = win.webContents;
  wc.on('render-process-gone', (_, details) => { failure = Error(details.reason); });
  if (!reopening) {
    await win.loadURL('about:blank');
    wc.debugger.attach('1.3');
    await wc.debugger.sendCommand('Page.enable');
    await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
      source: '(' + observe + ')(' + JSON.stringify(scene.name) + ')'
    });
  }
  await win.loadFile(path.join(root, 'dist/index.html'));
  win.show();
  win.focus();
  await wait('synthetic scene', () => js(`Boolean(
    document.querySelector('[data-drawing-canvas]') &&
    document.querySelector('.panel-tab.active .scene-name')?.textContent.includes('QA_Autosave74')
  )`));
}

const dirty = () => js("!!document.querySelector('.panel-tab.active .scene-name b')");
async function draw(index) {
  const send = event => win.webContents.sendInputEvent(event);
  send({ type: 'keyDown', keyCode: 'B' });
  send({ type: 'keyUp', keyCode: 'B' });
  await wait('brush', () => js("document.querySelector('.tool-btn.active')?.title.startsWith('Pincel')"));
  const { x, y } = await js(`(() => {
    const r = document.querySelector('[data-drawing-canvas]').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  const mouse = (type, i) => send({
    type, button: 'left', clickCount: 1, x: x - 48 + 8 * i, y: y + index * 24,
    modifiers: type === 'mouseUp' ? [] : ['leftButtonDown']
  });
  mouse('mouseDown', 0);
  for (let i = 1; i <= 12; i++) {
    await pause(16);
    mouse('mouseMove', i);
  }
  mouse('mouseUp', 12);
  await wait('dirty tab', dirty);
}

async function checkSave(index) {
  await wait('file:autoSave #' + (index + 1), () => saves.length > index, 11000);
  const { bytes } = saves[index];
  const result = await js('window.qaPacked[' + index + ']');
  assert.ok(result?.bytes, 'Missing successful project worker response after 5s tick');
  assert.ok(Buffer.from(result.bytes).equals(bytes), 'Worker and IPC bytes differ');
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const project = JSON.parse(await zip.file('scene.json').async('string'));
  for (const key of ['name', 'width', 'height']) assert.equal(project[key], scene[key]);
  assert.equal(result.count, project.layers.length);
  assert.equal(result.layers, result.count);
  const strokes = project.layers.flatMap(layer => layer.frames?.[1] || [])
    .filter(stroke => stroke.points?.length > 1);
  assert.equal(strokes.length, index + 1, 'Missing or duplicate synthetic stroke');
  return { trigger: result.trigger, worker: result.worker, bytes: bytes.length,
    ids: strokes.map(stroke => stroke.id) };
}

async function exercise() {
  await launch();
  const results = [];
  for (let i = 0; i < 2; i++) {
    await draw(i);
    results.push(await checkSave(i));
  }
  const [first, second] = results;
  assert.equal(saves[1].id, saves[0].id);
  assert.ok(first.ids[0] && second.ids.includes(first.ids[0]));
  assert.equal(new Set(second.ids).size, 2);
  assert.equal(second.trigger.id, first.trigger.id);
  assert.equal(second.trigger.tick, first.trigger.tick + 1);
  const tickMs = second.trigger.time - first.trigger.time;
  const ipcMs = saves[1].time - saves[0].time;
  assert.ok(Math.abs(tickMs - 5000) < 750, 'Timer interval: ' + tickMs);
  // useAutoSave allows up to 2s of idle scheduling delay on either tick.
  assert.ok(Math.abs(ipcMs - 5000) < 2500, 'IPC interval: ' + ipcMs);
  assert.equal(await js('window.qaPacked.length'), 2);
  win.destroy();
  reopening = true;
  await launch();
  assert.ok(opened, 'Editor did not request saved bytes');
  assert.equal(await dirty(), false);
  if (failure) throw failure;
  console.log(JSON.stringify({ ok: true, tickMs, ipcMs, results, reopened: true }));
}

let finished = false;
function finish(error) {
  if (finished) return;
  finished = true;
  clearTimeout(watchdog);
  if (error) console.error(error);
  app.exit(error ? 1 : 0);
}
app.on('window-all-closed', () => {}); // Keep the harness alive between windows.
const watchdog = setTimeout(() => finish(Error('Autosave QA timed out')), 60000);
app.whenReady().then(exercise).then(() => finish(), finish);
