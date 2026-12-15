// Run with electron scripts/qa-44.cjs against the existing renderer and preload.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-qa44-'));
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
    // No preceding mouseMove: hover alone must not satisfy the click test.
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
  await click('[data-new-project-create]');
  await visible('.app-shell[data-workspace="animation"] [data-tool-group="perspective"]');
  await snapshot('animation');

  const failures = [];
  async function check(name, test) {
    try {
      await test();
      console.log('PASS', name);
    } catch (error) {
      failures.push(name);
      console.error('FAIL', name, error.message);
      await snapshot(name);
    }
  }
  await check('camadas', async () => {
    const panel = '.panel-layers[aria-label="Camadas"]';
    await visible('[data-panel-tab=layers]', 'Camadas');
    await visible(panel + ' [data-layer-list] [data-active="true"]');
  });
  await check('miniatura-background', async () => {
    const thumbnail = '.panel-layers [aria-label="Selecionar Background"] canvas.layer-thumbnail';
    await visible(thumbnail);
    const color = await evaluate(selector =>
      getComputedStyle(document.querySelector(selector)).backgroundColor, thumbnail);
    assert.equal(color, 'rgb(255, 255, 255)', 'Fundo CSS da miniatura de Background: ' + color);
  });
  await check('canvas-branco', async () => {
    const {x, y} = await visible('canvas[data-drawing-canvas]');
    // Sample the composited scene so CSS and painted backgrounds are both included.
    await until('centro branco da tela de desenho', async () => {
      const image = await wc.capturePage({x: x - 2, y: y - 2, width: 5, height: 5});
      const pixels = image.toBitmap();
      return pixels.length > 0 && pixels.every(channel => channel === 255);
    });
  });
  await check('perspectiva', async () => {
    const trigger = '[data-tool-group="perspective"]';
    const menu = '[data-tools-flyout="perspective"]';
    const native = trigger + ' select, select[aria-label="Perspectiva"]';
    const exists = selector => evaluate(s => !!document.querySelector(s), selector);
    assert.equal(await exists(native), false, 'Perspectiva ainda usa select nativo');
    assert.equal(await exists(menu), false, 'Menu já aberto antes do clique');
    await click(trigger);
    await visible(menu + ' button', '2 pontos de fuga');
    await snapshot('menu');
    await click(menu + ' button', '2 pontos de fuga');
    await until('fechamento do menu', async () => !(await exists(menu)));
    await visible(trigger + ' button[data-enabled="true"]');
    await click(trigger);
    await visible(menu + ' button[aria-pressed="true"]', '2 pontos de fuga');
  });
  assert.deepEqual(failures, []);
}

const watchdog = setTimeout(() => {
  console.error('Timeout QA 44');
  app.exit(1);
}, 60000);
app.whenReady().then(run).then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
}).finally(() => clearTimeout(watchdog));
