// From CelSketch: electron scripts/qa-search39.cjs (uses existing renderer and preload).
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-search39-'));
app.setPath('userData', profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
console.log('QA artifacts:', profile);

// Only the desktop shell is simulated. Keep the editor, tools and rendering intact.
for (const [channel, result] of Object.entries({
  'file:getLaunchFile': null, 'file:listRecoveries': [], 'file:checkRecovery': { exists: false },
  'app:getInfo': { version: require('../package.json').version, installMode: 'installed',
    platform: process.platform, editorOpen: false },
  'launcher:takeAction': null, 'launcher:getPrefs': { autoLaunchIfUpToDate: false },
  'updater:check': { updateAvailable: false }, 'updater:getLastCheck': null,
  'window:setDirty': null, 'system:listFonts': ['Segoe UI', 'Arial'],
  'ref:setBoardState': { ok: true }, 'ref:getBoardState': null, 'file:autoSave': { ok: true }
})) ipcMain.handle(channel, () => result);

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, label) {
  const deadline = Date.now() + 5000;
  do {
    const result = await read();
    if (result) return result;
    await pause(50);
  } while (Date.now() < deadline);
  throw Error('Timeout: ' + label);
}

let win;
async function run() {
  win = new BrowserWindow({ width: 1280, height: 800, useContentSize: true, show: false,
    webPreferences: { backgroundThrottling: false, preload: path.join(root, 'dist-electron/preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const wc = win.webContents;
  const inspect = (fn, ...args) => wc.executeJavaScript('(' + fn + ')(...' + JSON.stringify(args) + ')');
  const waitFor = (selector, present = true) => until(() => inspect((s, expected) =>
    !!document.querySelector(s) === expected, selector, present), (present ? 'show ' : 'hide ') + selector);
  const key = keyCode => {
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode });
  };
  async function click(selector, button = 'left', label = '') {
    const point = await until(() => inspect((s, name) => {
      const el = [...document.querySelectorAll(s)].find(node =>
        !name || node.querySelector('span')?.textContent.trim() === name);
      if (!el || el.disabled) return null;
      el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect();
      const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
      return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    }, selector, label), button + ' click ' + (label || selector));
    wc.sendInputEvent({ type: 'mouseMove', ...point });
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, ...point, button, clickCount: 1 });
  }

  const palette = '.command-palette[open]';
  const editor = '.tool-shortcut-dialog[open]';
  const eraser = '[data-shortcut-action="tool_eraser"]';
  const project = '[data-new-project-modal][open]';
  const state = () => inspect((tool, modal) => ({
    eraser: document.querySelector(tool)?.getAttribute('aria-pressed'),
    project: !!document.querySelector(modal)
  }), eraser, project);

  await win.loadFile(path.join(root, process.env.CELSKETCH_BENCH_DIR || 'dist', 'index.html'));
  win.show();
  win.focus();
  wc.focus();
  await click('[data-welcome-new]');
  await waitFor(project);
  await click('[data-new-project-create]');
  await waitFor(project, false);
  await waitFor('[data-drawing-canvas]');
  await waitFor(eraser);
  const trigger = await inspect(() => {
    const b = document.querySelector('.command-trigger');
    return { icon: !!b?.querySelector('svg')?.getClientRects().length, text: b?.innerText, title: b?.title };
  });
  assert.ok(trigger.icon, 'Lupa ausente');
  assert.doesNotMatch(trigger.text, /F3/i, 'F3 visível junto à lupa');
  assert.match(trigger.title, /pesquis|busca/i);
  assert.match(trigger.title, /\bF3\b/i, 'Tooltip sem F3');

  async function assign(label, shortcut) {
    const before = await state();
    key('F3');
    await waitFor(palette + ' input[role="combobox"]:focus');
    await wc.insertText(label);
    await click('#command-results [role="option"]', 'right', label);
    await waitFor(editor);
    await waitFor(palette, false);
    const target = await inspect(s => document.querySelector(s + ' p').textContent, editor);
    assert.ok(target.includes(label), 'Atribuição incorreta: ' + target);
    assert.deepEqual(await state(), before, 'Clique direito executou ' + label);
    key(shortcut);
    await waitFor(editor + ' .save-key:enabled');
    await click(editor + ' .save-key');
    await waitFor(editor, false);
    assert.deepEqual(await state(), before, 'Salvar executou ' + label);
    key(shortcut);
  }

  assert.deepEqual(await state(), { eraser: 'false', project: false });
  await assign('Borracha (Eraser)', 'F7');
  await waitFor(eraser + '[aria-pressed="true"]');
  await click('.command-trigger','right');
  await waitFor(editor);
  key('Escape');
  await waitFor(editor,false);
  key('F3');
  await waitFor(palette+' input:focus');
  await wc.insertText('F7');
  await waitFor('#command-results [role="option"] kbd');
  assert.match(await inspect(()=>document.querySelector('#command-results [role="option"]').innerText),/Borracha/);
  await click(palette+' input','right');
  await waitFor(editor);
  key('Escape');
  await waitFor(editor,false);
  await assign('Novo projeto', 'F9');
  await waitFor(project);
  console.log('PASS qa-search39: lupa, tooltip, F3, clique direito, F7 e F9');
}

setTimeout(() => { console.error('QA timeout'); app.exit(2); }, 45000);
app.whenReady().then(run).then(() => app.exit(0)).catch(async error => {
  console.error(error);
  if (win && !win.isDestroyed()) {
    const image = await win.webContents.capturePage().catch(() => null);
    if (image) fs.writeFileSync(path.join(profile, 'failure.png'), image.toPNG());
  }
  app.exit(1);
});
