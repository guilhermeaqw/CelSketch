// From CelSketch: electron scripts/qa-layout40.cjs (existing dist and preload only).
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const root = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-layout40-'));
app.setPath('userData', profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {}); // Recreate the renderer to test persistence.
console.log('QA artifacts:', profile);

// Simulate desktop services only. Use the real layout store and browser storage.
for (const [channel, value] of Object.entries({
  'file:getLaunchFile': null, 'file:listRecoveries': [], 'file:checkRecovery': { exists: false },
  'app:getInfo': { version: require('../package.json').version, installMode: 'installed',
    platform: process.platform, editorOpen: false },
  'launcher:takeAction': null, 'launcher:getPrefs': { autoLaunchIfUpToDate: false },
  'updater:check': { updateAvailable: false }, 'updater:getLastCheck': null,
  'window:setDirty': null, 'window:isMaximized': false, 'system:listFonts': ['Segoe UI', 'Arial'],
  'ref:setBoardState': { ok: true }, 'ref:getBoardState': null, 'file:autoSave': { ok: true }
})) ipcMain.handle(channel, () => value);

let win;
const layoutName = 'QA 40 · Ilustração';
const trigger = '[data-action="layout"]';
const menu = '.layout-trigger [role="menu"]';
const rail = '.panel-rail.rail-right';
const layers = rail + ' [data-group="layers"]';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
const js = code => win.webContents.executeJavaScript(code);
async function until(read, label) {
  const deadline = Date.now() + 6000;
  do {
    const result = await read();
    if (result) return result;
    await pause(60);
  } while (Date.now() < deadline);
  throw Error('Timeout: ' + label);
}
const visible = selector => js(`!!${query(selector)}?.getClientRects().length`);
async function click(selector) {
  await until(() => js(`(() => {
    const el = ${query(selector)};
    if (!el?.getClientRects().length || el.disabled) return false;
    el.scrollIntoView({block:'nearest'});
    el.click();
    return true;
  })()`), selector);
}
async function capture(name, selector) {
  await pause(250);
  const rect = selector && await js(`(() => {
    const r = ${query(selector)}.getBoundingClientRect();
    const x = Math.max(0, Math.floor(r.left) - 10), y = Math.max(0, Math.floor(r.top) - 10);
    return {x, y, width:Math.min(innerWidth, Math.ceil(r.right)+10)-x,
      height:Math.min(innerHeight, Math.ceil(r.bottom)+10)-y};
  })()`);
  const image = rect ? await win.webContents.capturePage(rect) : await win.webContents.capturePage();
  assert(!image.isEmpty(), name + ' screenshot is empty');
  fs.writeFileSync(path.join(profile, name + '.png'), image.toPNG());
}
async function editor() {
  win = new BrowserWindow({ width: 1360, height: 900, useContentSize: true, show: false,
    webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false,
      sandbox: true, preload: path.join(root, 'dist-electron/preload.js') } });
  await win.loadFile(path.join(root, 'dist', 'index.html'));
  await click('[data-welcome-new]');
  await click('[data-new-project-create]');
  await until(() => visible('[data-drawing-canvas]'), 'drawing canvas');
  await until(() => visible(rail), 'right panel');
  await js('document.fonts.ready.then(() => true)');
}
async function openMenu() {
  if (!await visible(menu)) await click(trigger);
  await until(() => visible(menu), 'Layout menu');
}
async function entries() {
  return js(`Array.from(${query(menu)}.querySelectorAll('[data-layout-id]'), el => ({
    id:el.dataset.layoutId, label:el.textContent.trim(),
    active:el.getAttribute('aria-checked')==='true'||el.getAttribute('aria-pressed')==='true'||
      el.dataset.active==='true'||el.textContent.includes('✓')
  }))`);
}
async function select(id) {
  await openMenu();
  // Built-in workspaces can still use their menu command ID.
  const selector = id === null ? '[data-command="menu:illustration"]'
    : await js(`'[data-layout-id="' + CSS.escape(${JSON.stringify(id)}) + '"]'`);
  await click(menu + ' ' + selector);
  await until(async () => !await visible(menu), 'menu closed after selecting ' + id);
}
async function panelState(expectLayers, label) {
  await until(async () => await visible(rail) && await visible(layers) === expectLayers, label);
  await capture(label, rail);
  const ids = await js(`Array.from(${query(rail)}.querySelectorAll('[data-group]'),
    el => el.dataset.group)`);
  assert.equal(ids.includes('layers'), expectLayers, label);
  assert(ids.length > 0, 'Right rail lost all panels');
  return ids;
}
async function run() {
  await editor();
  await click('.cs-color-settings');
  const models = '[aria-label="Modelo de cor"] button';
  await until(()=>visible(models),'color modes');
  for (const mode of ['RGB','Lab','HSV','HSL']) {
    await js(`[...document.querySelectorAll('${models}')].find(b=>b.textContent==='${mode}').click()`);
    await until(()=>js("localStorage.getItem('celsketch.colorSliderMode') === '"+mode+"'"),mode);
  }
  await click('.cs-color-settings');
  const initial = await panelState(true, '01-default-right');
  await openMenu();
  await capture('02-default-menu', menu);
  const original = await entries();
  const standard = original.find(item => item.active) ||
    original.find(item => item.id === 'illustration' || /Ilustração|Padrão/i.test(item.label)) ||
    (await visible(menu + ' [data-command="menu:illustration"]') ? {id:null} : null);
  assert(standard, 'Default layout missing: ' + JSON.stringify(original));
  await click('[data-layout-create]');
  await until(() => visible('[data-layout-name]'), 'layout name dialog');
  await js(`(() => {
    const field = document.querySelector('[data-layout-name]');
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(layoutName)});
    field.dispatchEvent(new Event('input', { bubbles:true }));
  })()`);
  await until(() => js(`${query('[data-layout-name]')}.value === ${JSON.stringify(layoutName)}`), 'layout name');
  await capture('03-create-dialog');
  await js(`(() => {
    const form = document.querySelector('[data-layout-name]').form;
    if (!form) throw Error('Layout name must belong to a form');
    form.requestSubmit();
  })()`);
  await until(async () => !await visible('[data-layout-name]'), 'layout created');
  assert.deepEqual(await panelState(true, '04-custom-right'), initial);
  await openMenu();
  const created = (await entries()).filter(item => item.label.includes(layoutName));
  assert.equal(created.length, 1, 'Expected a single named layout');
  const custom = created[0].id;
  assert(custom && !original.some(item => item.id === custom), 'Expected a new layout ID');
  await capture('05-custom-menu', menu);
  await click(trigger);
  await until(async () => !await visible(menu), 'close menu');
  await click(layers + ' .panel-hide');
  const hidden = await panelState(false, '06-hidden-right');
  assert.deepEqual(hidden, initial.filter(id => id !== 'layers'));
  await select(standard.id);
  assert.deepEqual(await panelState(true, '07-default-restored-right'), initial);
  await pause(550);
  await capture('00-header','.scene-header');
  const size=win.getContentSize();
  win.setContentSize(800,560);
  await pause(300);
  await capture('00-small','.scene-header');
  assert(await js("document.querySelector('.scene-header').scrollWidth <= document.querySelector('.scene-header').clientWidth+1"));
  win.setContentSize(...size);
  await pause(300);
  await click('.scene-actions [aria-label="Ações da cena"]');
  await until(()=>visible('.scene-tools'),'Ações');
  await capture('00-tools','.scene-tools');
  await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");

  await select(custom);
  assert.deepEqual(await panelState(false, '08-custom-restored-right'), hidden);

  // A new window discards Zustand state but keeps the isolated profile.
  win.webContents.session.flushStorageData();
  win.destroy();
  await editor();
  await openMenu();
  await capture('09-reopened-menu', menu);
  const persisted = (await entries()).filter(item => item.label.includes(layoutName));
  assert.deepEqual(persisted.map(item => item.id), [custom], 'Layout ID or name lost after reopening');
  await select(standard.id);
  assert.deepEqual(await panelState(true, '10-reopened-default-right'), initial);
  await select(custom);
  assert.deepEqual(await panelState(false, '11-reopened-custom-right'), hidden);
  console.log('PASS layout creation, isolation and persistence', {standard:standard.id, custom});
}

setTimeout(() => { console.error('QA timeout'); app.exit(2); }, 60000);
app.whenReady().then(run).then(() => app.exit(0)).catch(async error => {
  console.error(error);
  if (win && !win.isDestroyed()) await capture('failure').catch(console.error);
  app.exit(1);
});
