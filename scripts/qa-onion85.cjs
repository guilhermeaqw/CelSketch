// node scripts/qa-onion85.cjs project.celsketch (QA_ROUNDS defaults to 3)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const appRoot = process.env.QA_APP_ROOT ? path.resolve(process.env.QA_APP_ROOT) : root;
const mode = process.env.QA_ONION_MODE;
const rounds = Number(process.env.QA_ROUNDS ?? 3);
assert.ok(Number.isSafeInteger(rounds) && rounds > 0, 'Invalid QA_ROUNDS');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function launch() {
  assert.ok(process.argv[2], 'Usage: node scripts/qa-onion85.cjs project.celsketch');
  const { unpackProjectPayload, packProjectToZip } = require('../src/utils/projectCodec.ts');
  const p = await unpackProjectPayload({bytes: fs.readFileSync(process.argv[2])});
  // Isolate frame one of the supplied art from any existing animation.
  for (const layer of p.layers) {
    layer.frames = layer.frames?.[1] ? {2: layer.frames[1]} : {};
    layer.solo = false;
  }
  p.totalFrames = Math.max(3, p.totalFrames || 0);
  function line(x) {
    return [{ id: 'probe'+x, tool:'line', color:'#112233', size:p.width*35/924, opacity:1,
      points: [300,700].map(y => ({x:x*p.width/924, y:y*p.height/1013, pressure:1})) }];
  }
  p.layers.unshift({id:'qa-onion85', type:'drawing', name:'QA85', visible:true, opacity:1,
    frames:{1:line(180), 2:line(460), 3:line(740)}});
  const bytes = await packProjectToZip(p);
  // Keep pixel readback and its GPU overhead out of both timing runs.
  for (const mode of ['pixels','on','off']) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(),'cs-onion85-'));
    try {
      const file = path.join(profile,'fixture.celsketch');
      fs.writeFileSync(file,bytes);
      const env = {...process.env, QA_SHARED_FILE:file, QA_ONION_MODE:mode};
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawnSync(require('electron'), [__filename,'--user-data-dir='+profile],
        {env, stdio:'inherit', timeout:Math.min(120000*rounds,0x7fffffff)});
      if (child.error) throw child.error;
      assert.equal(child.status,0,mode+' failed');
    } finally {
      fs.rmSync(profile,{recursive:true,force:true,maxRetries:5});
    }
  }
}

const {desktop,setup}=require('./interaction/projectSession.cjs');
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
      await pause(16);
    }
  }

  await win.loadURL('about:blank');
  wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Page.enable');
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + setup + ')(false,' + (mode === 'off') + ',true)'
  });

  await win.loadFile(path.join(appRoot, 'dist/index.html'));
  wc.debugger.detach();
  win.show();
  win.focus();
  assert.equal(await js('!!window.__disableSharedProjection'), false);
  const scene = await wait('project', "document.querySelector('.panel-tab.active .scene-name span')?.textContent");
  await center(stage);
  const onion = 'button[title^="Onion Skin:"]';
  const wasOn = await js(`document.querySelector('${onion}')?.getAttribute('aria-pressed')`);

  assert.equal(wasOn,(mode === 'off')?'false':'true');
  await js("document.querySelectorAll('.timeline-transport button')[2].click()");
  await wait('frame2',"document.querySelector('.timeline-counter')?.textContent==='Quadro 2'");
  let initialHits, navigation;
  {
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

    if (mode === 'pixels') {
      function snapshot() {
        const read=selector=>{
          const c=document.querySelector(selector), b=document.createElement('canvas');
          b.width=c.width;b.height=c.height;
          const ctx=b.getContext('2d');ctx.drawImage(c,0,0);
          return ctx.getImageData(0,0,c.width,c.height).data
        };
        const a=read('canvas[data-drawing-canvas]'),n=read('.panel-navigator canvas');
        if(!window.probe){window.probe={a,n};return}
        let red=0,green=0,navChanges=0;
        for(let i=0;i<a.length;i+=4){
          const r=probe.a[i]-a[i],g=probe.a[i+1]-a[i+1];
          if(r-g>25)red++; if(g-r>25)green++;
        }
        for(let i=0;i<n.length;i+=4)if(Math.abs(n[i]-probe.n[i])>2 || Math.abs(n[i+1]-probe.n[i+1])>2)navChanges++;
        delete window.probe;return {red,green,navChanges}
      }
      const snap=()=>js('('+snapshot+')()');
      const toggle=async()=>{await js("document.querySelector('button[title^=Onion]').click()");await pause(650)};
      await snap();
      await toggle();
      const pixels = await snap();
      console.log(JSON.stringify({mode, ...pixels}));
      assert.ok(pixels.red && pixels.green, 'Missing onion neighbors');
      assert.equal(pixels.navChanges, 0, 'Navigator changed with onion skin');
      return;
    }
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
    for (let i = 0; i < 6; i++) {
      await drag({ x: x - 70, y: y - 50 + i * 18 }, 140, 10, 14);
      await pause(350);
    }
    await wait('dirty scene', dirty);
    const drawing = await js('window.qaEnd()');
    assert.ok(drawing.navigatorPaints>0);
    assert.equal(await js("document.querySelector('.timeline-counter').textContent"),'Quadro 2');
    assert.equal(await js("document.querySelector('button[title^=Onion]').getAttribute('aria-pressed')"),wasOn);
    return { drawing };
  }

  const results = [];
  let last;
  for (let round = 1; round <= rounds; round++) {
    memory.begin();
    last = await drawRound();
    results.push({ round, ...last, ram: memory.end() });
  }

  console.log(JSON.stringify({
    version: require(path.join(appRoot, 'package.json')).version, scene, wasOn, mode,
    navigation, ...last, initialHits, peakMiB: memory.peakMiB,
    rounds: results
  }));
}

if (!process.versions.electron) {
  launch().catch(error => { console.error(error); process.exitCode=1; });
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const file = process.env.QA_SHARED_FILE;
  assert.ok(file, 'Use node scripts/qa-onion85.cjs');
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  desktop(ipcMain, file, appRoot);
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

    const memory = monitorMemory(app, win.webContents);
    return exercise(win, memory).finally(memory.stop);
  }).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
}
