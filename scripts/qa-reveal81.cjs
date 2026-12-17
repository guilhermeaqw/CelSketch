// node scripts/qa-reveal81.cjs — uses existing dist and dist-electron.
// Only desktop services are stubbed. No store injection or synthetic DOM clicks.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(process.env.QA_APP_ROOT || path.join(__dirname, '..'));
const html = path.join(root, 'dist/index.html');
const preload = path.join(root, 'dist-electron/preload.js');

async function fixture() {
  const JSZip = require('jszip');
  const layer = (id, props = {}) => ({
    id, name: id, type: 'drawing', visible: true, locked: false, solo: false,
    opacity: 1, tagColor: '#777777', nodeX: 120, nodeY: 80, frames: {}, ...props
  });
  const folder = (id, parentId) => layer(id, { type: 'folder', collapsed: true, parentId });
  const mark = {
    id: 'center-fill', tool: 'fill', artLayer: 'LA', color: '#e02050', swatchId: 'red',
    size: 1, opacity: 1, smoothing: 0, minSizeRatio: 1,
    points: [[96, 64], [416, 64], [416, 320], [96, 320]].map(([x, y]) => ({ x, y, pressure: 1 }))
  };
  const scene = {
    version: '2.0', name: 'QA Reveal 81', width: 512, height: 384, fps: 24,
    totalFrames: 1, playStart: 1, playEnd: 1, swatches: [],
    layers: [
      layer('start'), // First drawing is active on open, but has no pixels.
      folder('outer'), folder('inner', 'outer'),
      layer('target', { parentId: 'inner', frames: { 1: [mark] } }),
      folder('other'), layer('unrelated', { parentId: 'other' })
    ]
  };
  const zip = new JSZip();
  zip.file('scene.json', JSON.stringify(scene));
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-reveal81-'));
  try {
    const file = path.join(profile, 'reveal81.celsketch');
    fs.writeFileSync(file, await fixture());
    const env = { ...process.env, QA_REVEAL81_FILE: file };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawnSync(require('electron'), [__filename, '--user-data-dir=' + profile],
      { env, stdio: 'inherit', timeout: 90000 });
    if (child.error) throw child.error;
    assert.equal(child.status, 0, 'Electron QA failed');
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

function desktop(ipcMain, file) {
  const { version } = require(path.join(root, 'package.json'));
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

// Serialized into the real renderer. Small trees retain hidden DOM nodes.
function inspect() {
  const panel = document.querySelector('.panel-layers');
  const row = id => panel?.querySelector('.layer-entry[data-move-layer="' + id + '"]');
  const expanded = id => row(id)?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded');
  function visible(id) {
    const item = row(id);
    if (!item || item.hidden || !item.getClientRects().length) return false;
    const r = item.getBoundingClientRect();
    return item.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  }
  const canvas = document.querySelector('canvas[data-drawing-canvas]');
  let point = null, pixel = null;
  if (canvas?.width && canvas.height) {
    const box = canvas.getBoundingClientRect();
    const x = Math.round(box.left + box.width / 2);
    const y = Math.round(box.top + box.height / 2);
    if (document.elementFromPoint(x, y) === canvas) point = { x, y };
    pixel = Array.from(canvas.getContext('2d').getImageData(
      Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data);
  }
  return {
    point, pixel, held: !!document.querySelector('.stage-status')?.textContent.includes('D + Clique'),
    active: panel?.querySelector('.layer-entry[data-active="true"]')?.dataset.moveLayer,
    selected: row('target')?.dataset.selected,
    targetVisible: visible('target'), unrelatedVisible: visible('unrelated'),
    outer: expanded('outer'), inner: expanded('inner'), other: expanded('other'),
    innerVisible: visible('inner')
  };
}

async function exercise(win) {
  const wc = win.webContents;
  const read = () => wc.executeJavaScript('(' + inspect.toString() + ')()');
  async function wait(label, predicate, timeout = 5000) {
    const end = Date.now() + timeout;
    let state;
    do {
      state = await read();
      if (predicate(state)) return state;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < end);
    throw Error(label + ' — last state ' + JSON.stringify(state));
  }
  await win.loadFile(html);
  win.show();
  win.focus();
  wc.focus();
  const before = await wait('Expected the red fixture at stage center', s =>
    s.active === 'start' && s.outer === 'false' && s.other === 'false' &&
    s.point && s.pixel[0] > 160 && s.pixel[1] < 100 && s.pixel[2] < 140, 20000);
  assert.equal(before.innerVisible, false);
  assert.equal(before.targetVisible, false);
  assert.equal(before.unrelatedVisible, false);
  assert.equal(before.held, false);
  wc.sendInputEvent({ type: 'mouseMove', ...before.point });
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'D' });
  try {
    const ready = await wait('Stage did not enter D pick mode', s => s.held && s.point);
    assert.equal(ready.active, 'start');
    assert.equal(ready.outer, 'false');
    for (const type of ['mouseDown', 'mouseUp']) {
      wc.sendInputEvent({ type, ...ready.point, button: 'left', clickCount: 1 });
    }
  } finally {
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'D' });
  }
  const after = await wait('D+click must reveal and select target', s =>
    !s.held && s.active === 'target' && s.selected === 'true' && s.targetVisible &&
    s.outer === 'true' && s.inner === 'true' && s.innerVisible);
  assert.equal(after.other, 'false', 'Unrelated folder expanded');
  assert.equal(after.unrelatedVisible, false);
  assert.deepEqual(after.pixel, before.pixel, 'Stage center changed after pick');
  console.log('PASS qa-reveal81', JSON.stringify({ before, after }));
}

function runElectron() {
  for (const file of [html, preload]) assert.ok(fs.existsSync(file), 'Missing existing editor file: ' + file);
  const { app, BrowserWindow, ipcMain } = require('electron');
  const file = process.env.QA_REVEAL81_FILE;
  assert.ok(file, 'Use node scripts/qa-reveal81.cjs');
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  desktop(ipcMain, file);
  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      width: 1440, height: 960, useContentSize: true, show: false,
      webPreferences: { preload, backgroundThrottling: false, contextIsolation: true,
        sandbox: true, nodeIntegration: false }
    });
    win.webContents.on('render-process-gone', (_, details) => {
      console.error(details.reason);
      app.exit(1);
    });
    win.on('closed', () => app.exit(1));
    await exercise(win);
    win.removeAllListeners('closed');
  }).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
}

module.exports = { fixture };
if (process.versions.electron) runElectron();
else if (require.main === module) {
  launch().catch(error => { console.error(error); process.exitCode = 1; });
}
