// Run with electron scripts/qa-paste45.cjs against the existing renderer and preload.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-paste45-'));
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
    width: 1280, height: 900, useContentSize: true, show: false,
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
  async function click(selector, text, modifiers = []) {
    const point = await visible(selector, text);
    // No preceding mouseMove: hover alone must not satisfy the click test.
    for (const type of ['mouseDown', 'mouseUp']) {
      wc.sendInputEvent({type, ...point, modifiers, button:'left', clickCount:1});
    }
  }
  const snapshot = async name =>
    fs.writeFileSync(path.join(out, name + '.png'), (await wc.capturePage()).toPNG());


  const stage = 'canvas[data-drawing-canvas]';
  const row = '.panel-layers [data-layer-list] .layer-entry';
  const active = row + '[data-active="true"]';
  const expand = '.panel-layers button[aria-label="Expandir seleção…"]';
  const imageSize = [128, 96];

  // DOM events exercise the editor handlers without Chromium's native copy/paste.
  // During Ctrl+C only, observe the actual PNG crop, forwarding the call unchanged.
  async function ctrl(key) {
    const result = await evaluate((selector, key) => {
      const target = document.querySelector(selector);
      const init = {key, code:'Key' + key.toUpperCase(), ctrlKey:true, bubbles:true, cancelable:true};
      const proto = HTMLCanvasElement.prototype;
      const encode = proto.toDataURL;
      let crop;
      if (key === 'c') {
        proto.toDataURL = function (...args) {
          if (args[0] === 'image/png') crop = [this.width, this.height];
          return encode.apply(this, args);
        };
      }
      try {
        const down = new KeyboardEvent('keydown', init);
        target.dispatchEvent(down);
        target.dispatchEvent(new KeyboardEvent('keyup', init));
        return {handled:down.defaultPrevented, crop};
      } finally {
        if (key === 'c') proto.toDataURL = encode;
      }
    }, stage, key);
    assert.ok(result.handled, 'Atalho ignorado: Ctrl+' + key.toUpperCase());
    return result.crop;
  }

  async function installClipboard() {
    await evaluate(async ([width, height]) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ff00cc';
      ctx.fillRect(0, 0, width, height);
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!png) throw Error('PNG de teste indisponível');
      const item = new ClipboardItem({'image/png':png});
      const stats = window.qaPaste = {reads:0, writes:0};
      const blockWrite = async () => { stats.writes++; };
      Object.defineProperty(navigator, 'clipboard', {value:Object.freeze({
        read:async () => { stats.reads++; return [item]; },
        readText:async () => '',
        write:blockWrite, writeText:blockWrite
      })});
      for (const type of ['copy','cut','paste']) {
        window.addEventListener(type, event => event.preventDefault(), true);
      }
    }, imageSize);
  }

  const layers = () => evaluate(selector => [...document.querySelectorAll(selector)].map(el => ({
    id:el.dataset.moveLayer, active:el.dataset.active === 'true',
    name:el.querySelector('.layer-name').textContent.trim()
  })), row);

  // Read the thumbnail bitmap, excluding the CSS paper and other layers.
  const ink = () => evaluate(selector => {
    const c = document.querySelector(selector);
    if (!c) return 0;
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i+3] && data[i] < 120 && data[i+1] < 120 && data[i+2] < 120) count++;
    }
    return count;
  }, active + ' canvas.layer-thumbnail');

  async function draw() {
    const {x,y} = await visible(stage);
    const send = (type, dx) => wc.sendInputEvent({
      type, x:x+dx, y:y-60, button:'left', clickCount:1,
      modifiers:type === 'mouseUp' ? [] : ['leftButtonDown']
    });
    send('mouseDown', -120);
    try {
      for (let dx = -110; dx <= 120; dx += 10) {
        send('mouseMove', dx);
        await pause(16);
      }
    } finally {
      send('mouseUp', 120);
    }
    await until('traço na miniatura original', ink);
  }

  async function pasted(original) {
    await until('camada Colagem ativa', async () => {
      const rows = await layers();
      return rows.length === 2 && rows[0].active && rows[0].name === 'Colagem' &&
        rows[0].id !== original.id && rows[1].id === original.id && !rows[1].active;
    });
  }

  async function scenario() {
    win.showInactive();
    await win.loadFile(path.join(root, 'dist/index.html'));
    await installClipboard();
    await click('[data-welcome-new]');
    await click('label:has([data-new-project-category="animation"])');
    await click('label:has([data-new-project-fixed])');
    const size = await evaluate(() => ['width','height'].map(d =>
      document.querySelector('[data-new-project-' + d + ']').valueAsNumber));
    await click('[data-new-project-create]');
    await visible(active + ' .layer-preview');
    const initial = await layers();
    assert.equal(initial.length, 1);
    assert.equal(await ink(), 0);
    await draw();
    await ctrl('a');
    await visible(expand);
    assert.deepEqual(await ctrl('c'), size, 'Ctrl+A deve copiar toda a tela');
    await ctrl('v');
    await pasted(initial[0]);
    await until('traço na miniatura colada', ink);
    assert.equal(await evaluate(() => window.qaPaste.reads), 0, 'Cópia interna perdeu prioridade');
    await snapshot('stroke-pasted');
    console.log('PASS traço e Ctrl+A/C/V');

    await ctrl('z');
    await until('desfazer apenas a colagem', async () => (await layers()).length === 1);
    assert.deepEqual(await layers(), initial);
    await until('traço preservado após Ctrl+Z', ink);
    await snapshot('undo');
    console.log('PASS Ctrl+Z');

    if (await evaluate(s => !!document.querySelector(s), expand)) await ctrl('d');
    await until('seleção anterior limpa', () => evaluate(s => !document.querySelector(s), expand));
    await ctrl('c');
    await ctrl('v');
    await until('duplicar a camada sem seleção',async()=>{
      const rows=await layers();
      return rows.length===2 && rows[0].active && rows[0].name.includes('cópia');
    });
    await ctrl('z');
    await until('desfazer duplicação',async()=>(await layers()).length===1);
    console.log('PASS duplicar camada inteira');
    await ctrl('z');
    await until('limpar traço',async()=>await ink()===0);
    // A focus change makes the editor consult the simulated system clipboard.
    await evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
    await ctrl('v');
    assert.deepEqual(await layers(),initial);
    assert.ok(await evaluate(() => window.qaPaste.reads > 0), 'PNG simulado não foi lido');
    await until('PNG magenta no centro da tela', () => evaluate(selector => {
      const c = document.querySelector(selector);
      const [r,g,b,a] = c.getContext('2d').getImageData(c.width>>1,c.height>>1,1,1).data;
      return r > 240 && g < 15 && Math.abs(b-204) < 12 && a === 255;
    }, stage));
    await snapshot('png-pasted');
    console.log('PASS imagem do clipboard simulado');

    const before = await layers();
    await click(active + ' .layer-preview', undefined, ['control']);
    await visible(expand);
    assert.deepEqual(await layers(), before);
    assert.deepEqual(await ctrl('c'), imageSize, 'Silhueta da imagem colada');
    await snapshot('silhouette');
    await click(expand);
    // The button opens the pixel-count window; OK applies it in one go.
    await click('.selection-resize-dialog button.selection-resize-ok');
    const expected = imageSize.map(n => n + 2);
    await until('expansão de 1 px em cada lado', async () => {
      const crop = await ctrl('c');
      return crop && crop[0] === expected[0] && crop[1] === expected[1];
    });
    assert.equal(await evaluate(() => window.qaPaste.writes), 0, 'Escrita inesperada no clipboard simulado');
    await snapshot('expanded');
    await ctrl('d');
    await evaluate(async selector=>{
      const c=document.querySelector(selector),r=c.getBoundingClientRect(),dt=new DataTransfer();
      const png=await (await navigator.clipboard.read())[0].getType('image/png');
      dt.items.add(new File([png],'Brilho.png',{type:'image/png'}));
      c.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt,clientX:r.left+r.width/2,clientY:r.top+r.height/2}));
    },stage);
    await until('imagem em camada própria',async()=>{const l=await layers();return l.length===2&&l[0].name==='Brilho'&&l[0].active});
    console.log('PASS drop');
    await evaluate(async()=>{
      const png=await (await navigator.clipboard.read())[0].getType('image/png');
      const original=HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click=function(){
        if(this.type!=='file')return original.call(this);
        HTMLInputElement.prototype.click=original;
        const dt=new DataTransfer();
        dt.items.add(new File([png],'Aberta.png',{type:'image/png'}));
        this.files=dt.files;
        this.dispatchEvent(new Event('change'));
      };
    });
    await click('.menu-btn','Arquivo');
    await click('.dropdown-item','Importar›');
    await click('.dropdown-item','Abrir imagem…');
    await until('abrir em nova cena',()=>evaluate(()=>document.querySelector('.scene-title').textContent.includes('Aberta.celsketch — 128×96')));
    await until('camada da imagem aberta',async()=>(await layers())[0]?.name==='Aberta');
    console.log('PASS abrir imagem');
    console.log('PASS Ctrl+clique na miniatura e expansão de 128×96 para 130×98');
  }

  try {
    await scenario();
  } catch (error) {
    await snapshot('failure');
    throw error;
  }
}

const watchdog = setTimeout(() => {
  console.error('Timeout QA paste 45');
  app.exit(1);
}, 60000);
app.whenReady().then(run).then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
}).finally(() => clearTimeout(watchdog));
