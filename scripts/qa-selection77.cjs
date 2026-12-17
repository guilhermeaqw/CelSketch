// node scripts/qa-selection77.cjs  (BASELINE=1 disables shared projection)
// Uses the existing dist and dist-electron. Only desktop services are stubbed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const appRoot = process.env.QA_APP_ROOT ? path.resolve(process.env.QA_APP_ROOT) : root;
const baseline = Boolean(process.env.BASELINE);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-selection77-'));
  try {
    const file = path.join(profile, 'icon-test65.celsketch');
    fs.copyFileSync(process.argv[2] || path.resolve(root, '../icon-test65.celsketch'), file);
    const env = { ...process.env, QA_SHARED_FILE: file };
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

// Runs in the editor's main world before its first script.
function setup(disable, noOnion) {
  window.__sharedHits=0;
  if (disable) window.__disableSharedProjection = true;
  localStorage.setItem('celsketch_user_prefs', JSON.stringify({ autoSaveEnabled: false, onionSkin: !noOnion }));
}

async function exercise(win) {
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const send = event => wc.sendInputEvent(event);
  const stage = 'canvas[data-drawing-canvas]';
  const nav = '.panel-navigator canvas';
  async function wait(label, code) {
    const end = Date.now() + 6000;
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
  await win.loadURL('about:blank');
  wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Page.enable');
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + setup + ')(' + baseline + ',' + Boolean(process.env.QA_NO_ONION) + ')'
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
  function ctrl(keyCode) {
    for (const type of ['keyDown','keyUp']) send({type,keyCode,modifiers:['control']});
  }
  const selected = "!!document.querySelector('.selection-bar')";
  const active = "document.querySelector('.panel-layers .layer-entry[data-active=true]')?.dataset.moveLayer";
  const ids = await js("Array.from(document.querySelectorAll('.panel-layers .layer-entry:has(.layer-name)'), r=>r.dataset.moveLayer).slice(0,2)");
  assert.ok(ids.length === 2 && ids.every(Boolean) && ids[0] !== ids[1], 'Need two layers');
  await js(`window.qaPaints=0;
    const proto=CanvasRenderingContext2D.prototype, fill=proto.fillRect;
    proto.fillRect=function(...args){
      if(this.canvas.hasAttribute('data-drawing-canvas')) window.qaPaints++;
      return fill.apply(this,args);
    };true`);
  const paints={clear:[],switchLayer:[]};
  const pointer = process.env.QA_PEN ? 'pen' : 'mouse';
  await js(`window.qaReads=0;window.qaCost=[];
    const read=CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData=function(x,y,w,h,...rest){
      if(w===7 && h%7===0) window.qaReads++;
      const start=performance.now();
      const result=read.call(this,x,y,w,h,...rest);
      if(w===7 && h>7) window.qaCost.push(+(performance.now()-start).toFixed(1));
      return result;
    };true`);
  const picks = [];
  send({type:'keyDown',keyCode:'D'});
  await pause(120);
  const points = [[0,0],[-160,-160],[80,80],[160,-160],[-100,10],[0,0],[0,200],[40,-40],[120,120],[-180,150]];
  if(process.env.QA_GRID) {
    for(let y=-240;y<=240;y+=40) for(let x=-220;x<=220;x+=40) points.push([x,y]);
  }
  const held = "document.querySelector('.stage-status')?.textContent.includes('D + Clique')";
  for(const [dx,dy] of points){
    if (!await js(held)) {
      await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'d',code:'KeyD',bubbles:true,cancelable:true}))");
      await pause(60);
    }
    const ms = await js(`(()=>{
      if (!(${held})) throw Error('Lost D before probe');
      const canvas=document.querySelector('[data-drawing-canvas]'), box=canvas.getBoundingClientRect();
      const start=performance.now();
      for(const type of ['pointerdown','pointerup'])canvas.dispatchEvent(new PointerEvent(type,{
        pointerId:1,pointerType:'${pointer}',pressure:type==='pointerdown'?0.7:0,isPrimary:true,bubbles:true,button:0,buttons:type==='pointerdown'?1:0,
        clientX:box.left+box.width/2+${dx},clientY:box.top+box.height/2+${dy}
      }));
      return performance.now()-start;
    })()`);
    await pause(process.env.QA_GRID ? 60 : 80);
    picks.push([ms,await js(active)]);
  }
  send({type:'keyUp',keyCode:'D'});
  await pause(100);
  console.log(JSON.stringify(picks));
  console.log('batch read times',await js('JSON.stringify(window.qaCost.slice(0,25))'));
  console.log(JSON.stringify({reads:await js('window.qaReads'), probes:picks.length}));
  if(process.env.QA_COMPARE){
    const lines=fs.readFileSync(process.env.QA_COMPARE,'utf8').split(/\r?\n/);
    const before=JSON.parse(lines.find(line=>line.startsWith('[[')));
    assert.deepEqual(picks.map(row=>row[1]),before.map(row=>row[1]),'D selected a different layer');
  }
  assert.ok(new Set(picks.map(row=>row[1])).size>1,'D failed to switch layers');
  const clear = [], switchLayer = [];
  // Measure from dispatch through the first animation frame observing the DOM
  // change and one more frame to allow a paint.
  async function measure(samples, condition, dispatch) {
    await js('window.qaPaints=0; window.qaBegin = performance.now()');
    await dispatch();
    samples.push(await js(`new Promise((resolve,reject)=>{
      function check(){
        if (${condition}) return requestAnimationFrame(()=>resolve(performance.now()-qaBegin));
        if (performance.now()-qaBegin>5000) return reject(Error('UI transition timed out'));
        requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    })`));
    paints[samples===clear?'clear':'switchLayer'].push(await js('window.qaPaints'));
    assert.ok(await js(condition), condition);
  }
  for (let i=0;i<5;i++) {
    assert.equal(await js(selected), false);
    ctrl('A');
    await wait('Ctrl+A', selected);
    await pause(120);
    await measure(clear, '!' + selected, ()=>ctrl('D'));
    const current = await js(active);
    const target = ids.find(id=>id!==current);
    const selector = await js(`'.panel-layers [data-move-layer="' + CSS.escape(${JSON.stringify(target)}) + '"] .layer-name'`);
    await measure(switchLayer, active + '===' + JSON.stringify(target),
      ()=>js(`document.querySelector(${JSON.stringify(selector)}).click()`));
  }
  function stats(samples) {
    const ms = samples.map(v=>Math.round(v*10)/10).sort((a,b)=>a-b);
    return {n:ms.length,p50Ms:ms[2],p95Ms:ms[4],maxMs:ms.at(-1),samplesMs:ms};
  }
  console.log(JSON.stringify({scene,paints,ctrlD:stats(clear),switchLayer:stats(switchLayer),peakMiB:global.peakMiB}));
}

if (!process.versions.electron) {
  launch();
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const file = process.env.QA_SHARED_FILE;
  assert.ok(file, 'Use node scripts/qa-selection77.cjs');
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
