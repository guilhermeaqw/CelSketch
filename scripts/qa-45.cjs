// Run with electron scripts/qa-45.cjs against the existing renderer and preload.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-qa45-'));
app.setPath('userData', path.join(out, 'profile'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
console.log('QA artifacts:', out);
// Stub desktop services only. The editor uses a clean profile and its default layout.
for (const [channel, result] of Object.entries({
  'file:getLaunchFile':null, 'file:listRecoveries':[], 'file:checkRecovery':{exists:false},
  'app:getInfo':{version:require('../package.json').version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null, 'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false}, 'updater:getLastCheck':null,
  'window:setDirty':null, 'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true}, 'ref:getBoardState':null, 'file:autoSave':{ok:true}
})) ipcMain.handle(channel, () => result);

async function run() {
  const win = new BrowserWindow({
    width: 1280, height: 800, useContentSize: true, show: false,
    webPreferences: {
      preload: path.join(root, 'dist-electron/preload.js'), backgroundThrottling: false,
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  const wc = win.webContents;
  const evaluate = (fn, ...args) =>
    wc.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(label, read) {
    const deadline = Date.now() + 8000;
    do {
      const result = await read();
      if (result) return result;
      await pause(60);
    } while (Date.now() < deadline);
    throw Error('Não encontrado ou inacessível: ' + label);
  }

  // Hit testing also detects clipped rows and controls covered by other panels.
  function visible(selector, text) {
    return until(text || selector, () => evaluate((selector, text) => {
      for (const el of document.querySelectorAll(selector)) {
        if (text && el.textContent.trim() !== text) continue;
        if (!el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) || el.matches(':disabled')) continue;
        const rect = el.getBoundingClientRect();
        const x = Math.floor(rect.left + rect.width / 2);
        const y = Math.floor(rect.top + rect.height / 2);
        if (el.contains(document.elementFromPoint(x, y))) return {x, y};
      }
    }, selector, text));
  }
  async function click(selector, text) {
    const point = await visible(selector, text);

    for (const type of ['mouseDown', 'mouseUp']) {
      wc.sendInputEvent({type, ...point, button:'left', clickCount:1});
    }
  }
  const snapshot = async name =>
    fs.writeFileSync(path.join(out, name + '.png'), (await wc.capturePage()).toPNG());

  win.showInactive();
  await win.loadFile(path.join(root, 'dist/index.html'));
  await click('[data-welcome-new]');
  await click('label:has([data-new-project-category="animation"])');
  await visible('label:has([data-new-project-category="animation"]:checked)');
  await click('label:has([data-new-project-fixed])');
  await click('[data-new-project-create]');
  await visible('.app-shell[data-workspace="animation"] canvas[data-drawing-canvas]');

  const nav = '.panel-navigator canvas';
  const toggle = '[data-panel-toggle="navigator"]';
  const view = '.menu-btn[data-action="view"]';
  const layout = '.menu-btn[data-action="layout"]';
  const exists = selector => evaluate(s => !!document.querySelector(s), selector);

  async function setNavigator(show) {
    await click(view);
    await click('[role="menu"][aria-label="Exibir"] .dropdown-item > span:first-child', 'Painéis');
    await visible(toggle);
    const checked = () => evaluate(s => document.querySelector(s)?.getAttribute('aria-checked'), toggle);
    // Exercise the opening action even if the factory layout already includes the panel.
    if (show && await checked() === 'true') {
      await click(toggle);
      await until('ocultar Navegador', async () => await checked() === 'false');
    }
    await click(toggle + '[aria-checked="' + !show + '"]');
    await until('estado de Navegador', async () => await checked() === String(show));
    await click(view);
    if (show) await visible(nav);
    else await until('fechar Navegador', async () => !(await exists(nav)));
  }

  // Measure the paper itself, independent of the navigator's viewport indicator.
  const paperCenter = () => evaluate(() => {
    const c = document.querySelector('canvas[data-drawing-canvas]');
    const row = c.getContext('2d').getImageData(0, Math.floor(c.height / 2), c.width, 1).data;
    let sum = 0, count = 0;
    for (let x = 0; x < c.width; x++) {
      const i = 4 * x;
      if (row[i] > 240 && row[i+1] > 240 && row[i+2] > 240 && row[i+3] === 255) {
        sum += x;
        count++;
      }
    }
    return count > 50 ? sum / count : null;
  });

  async function navigate() {
    const {x, y} = await visible(nav);
    const span = await until('prévia desenhada no Navegador', () => evaluate(s => {
      const c = document.querySelector(s);
      const r = c.getBoundingClientRect();
      if (r.width < 40 || r.height < 24 || !c.width || !c.height) return false;
      const sample = document.createElement('canvas');
      sample.width = 32;
      sample.height = 18;
      const ctx = sample.getContext('2d');
      ctx.drawImage(c, 0, 0, 32, 18);
      const pixels = ctx.getImageData(0, 0, 32, 18).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 170 && pixels[i+1] > 170 && pixels[i+2] > 170 && pixels[i+3] > 200)
          return Math.round(Math.min(r.width, r.height * 16 / 9) * 0.28);
      }
    }, nav));
    const send = (type, offset) => wc.sendInputEvent({
      type, x:x + offset, y, button:'left', clickCount:1,
      modifiers:type === 'mouseUp' ? [] : ['leftButtonDown']
    });
    const before = await until('papel branco', paperCenter);
    send('mouseDown', -span);
    send('mouseUp', -span);
    const clicked = await until('clique à esquerda desloca o papel para a direita', async () => {
      const center = await paperCenter();
      return center > before + 10 && center;
    });
    await snapshot('click');

    // Require movement while held, so a second click on release cannot pass as a drag.
    send('mouseDown', -span);
    try {
      for (let i = 1; i <= 10; i++) {
        send('mouseMove', Math.round(span * (i / 5 - 1)));
        await pause(24);
      }
      const dragged = await until('arraste à direita desloca o papel para a esquerda', async () => {
        const center = await paperCenter();
        return center !== null && center < before - 10 && center;
      });
      console.log('Centro do papel (px)', {before, clicked, dragged});
    } finally {
      send('mouseUp', span);
    }
    await snapshot('drag');
  }

  async function saveLayout() {
    const name = 'QA 45 Navegador';
    await click(layout);
    await click('[data-layout-create]');
    await visible('[data-layout-name]');
    await wc.insertText(name);
    await click('.layout-dialog button[type="submit"]');
    await until('criação do layout', async () => !(await exists('.layout-dialog[open]')));
    const profile = await evaluate(name => {
      const library = JSON.parse(localStorage.getItem('studio.layouts.v3'));
      return library?.profiles.find(p => p.name === name && p.id === library.active);
    }, name);
    assert.equal(profile?.space, 'animation', 'Perfil de Animação não salvo');
    assert.ok(profile.layout.groups.some(g => g.tabs.includes('navigator')), 'Navegador ausente do layout');
    assert.ok(!profile.layout.hidden.includes('navigator'), 'Navegador salvo oculto');

    await click(layout);
    await click('[data-layout-id="animation"]');
    await setNavigator(false);
    await click(layout);
    await click('[data-layout-id]', name);
    await visible(nav);
    await snapshot('restored');
  }

  try {
    await setNavigator(true);
    await snapshot('navigator');
    console.log('PASS Exibir > Painéis > Navegador');
    const failures = [];
    for (const test of [navigate, saveLayout]) {
      try {
        await test();
        console.log('PASS', test.name);
      } catch (error) {
        console.error('FAIL', test.name, error);
        failures.push(test.name);
        await snapshot(test.name);
      }
    }
    assert.deepEqual(failures, []);
  } catch (error) {
    await snapshot('failure');
    throw error;
  }
}

const watchdog = setTimeout(() => {
  console.error('Timeout QA 45');
  app.exit(1);
}, 60000);
app.whenReady().then(run).then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
}).finally(() => clearTimeout(watchdog));
