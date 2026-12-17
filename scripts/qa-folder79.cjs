// node scripts/qa-folder79.cjs [project.celsketch]
// Uses the existing dist and dist-electron. Only desktop services are stubbed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const appRoot = process.env.QA_APP_ROOT ? path.resolve(process.env.QA_APP_ROOT) : root;

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-folder79-'));
  try {
    const file = path.join(profile, 'icon-test65.celsketch');
    const {unpackProjectPayload,packProjectToZip}=require('../src/utils/projectCodec.ts');
    const bytes=fs.readFileSync(process.argv[2] || path.resolve(root, '../icon-test65.celsketch'));
    const p=await unpackProjectPayload({bytes});
    const id='qa-outer-folder';
    assert.ok(p.layers.every(l=>l.id!==id));
    for(const l of p.layers) if(!l.parentId) l.parentId=id;
    const extra=Number(process.env.QA_EXTRA_ROWS || 0);
    for(let i=0;i<extra;i++) p.layers.push({
      type:'drawing',name:'Blank '+i,id:'qa-blank-'+i,parentId:id,frames:{},visible:true,opacity:1
    });
    p.layers.unshift({type:'folder', id, name:'QA', visible:true, opacity:1, frames:{}, collapsed:false});
    fs.writeFileSync(file,await packProjectToZip(p));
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
function setup(noOnion) {
  localStorage.setItem('celsketch_user_prefs', JSON.stringify({ autoSaveEnabled: false, onionSkin: !noOnion }));
}

async function exercise(win) {
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const send = event => wc.sendInputEvent(event);
  const stage = 'canvas[data-drawing-canvas]';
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
  await win.loadURL('about:blank');
  wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Page.enable');
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + setup + ')(' + Boolean(process.env.QA_NO_ONION) + ')'
  });
  await win.loadFile(path.join(appRoot, 'dist/index.html'));
  wc.debugger.detach();
  win.show();
  win.focus();
  const scene = await wait('project', "document.querySelector('.panel-tab.active .scene-name span')?.textContent");
  await center(stage);
  await pause(500);
  const row = '.panel-layers .layer-entry:not([hidden])';
  const ids = await js(`Array.from(document.querySelectorAll('${row}'), r=>r.dataset.moveLayer)`);
  const folder='qa-outer-folder';
  assert.equal(ids[0],folder);
  const byId = id => row + '[data-move-layer="' + id + '"]';

  // Group a known range only in the disposable copy, before sampling.
  async function press(selector, modifiers=[]) {
    const {x,y} = await center(selector);
    send({type:'mouseMove',x,y});
    for (const type of ['mouseDown','mouseUp']) send({type,button:'left',clickCount:1,x,y,modifiers});
  }
  const button = byId(folder)+' button[aria-expanded]';
  const icon = button+' svg';
  await center(icon);
  await pause(600);

  function observe(button, row) {
    const toggle = () => document.querySelector(button);
    const proto = CanvasRenderingContext2D.prototype;
    const fill = proto.fillRect;
    let paints=0, clicks=0, start=0, dispatch=0, committed=0;
    const observer=new MutationObserver(()=>{
      if(start && dispatch && !committed) committed=performance.now()-dispatch;
    });
    observer.observe(toggle(),{attributes:true,attributeFilter:['aria-expanded']});
    // drawStagePaper starts each redraw with a full backdrop fill at DPR 1.
    proto.fillRect=function(x,y,w,h) {
      if (this.canvas.hasAttribute('data-drawing-canvas') && x===0 && y===0 &&
          Math.abs(w-this.canvas.width)<=1 && Math.abs(h-this.canvas.height)<=1) paints++;
      return fill.apply(this,arguments);
    };
    document.addEventListener('mousedown', e=>{
      if(e.isTrusted && toggle()?.contains(e.target)) {
        start=performance.now();
        paints=0; committed=0; dispatch=0;
      }
    },true);
    document.addEventListener('click', e=>{
      if(e.isTrusted && toggle()?.contains(e.target)){ clicks++; dispatch=performance.now(); }
    },true);
    const expanded = () => toggle()?.getAttribute('aria-expanded');
    window.snapshotRows = () => {
      const rows=Array.from(document.querySelectorAll(row));
      const id=r=>r.dataset.moveLayer;
      const visible=rows.filter(r=>{
        const rect=r.getBoundingClientRect();
        return r.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
      }).map(id);
      return {expanded:expanded(),ids:rows.map(id),visible,clicks,paints,committed};
    };
    window.measureToggle = expected => new Promise((resolve,reject)=>{
      const deadline=performance.now()+5000;
      function check(){
        if(performance.now()>deadline) return reject(Error('Folder click timed out'));
        if(start && expanded()===expected) return requestAnimationFrame(()=>{
          const ms=performance.now()-start;
          start=0;
          resolve(Math.round(ms*10)/10);
        });
        requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    });
  }
  await js(`(${observe})(${JSON.stringify(button)},${JSON.stringify(row)})`);
  const open=ids, closed=[folder];
  const states={};
  function validate(s,expanded) {
    assert.equal(s.expanded,String(expanded));
    const expected=expanded?open:closed;
    assert.deepEqual(s.ids,expected);
    assert.ok(s.visible.length>=(expanded?4:1));
    assert.deepEqual(s.visible,expected.slice(0,s.visible.length));

    if(states[s.expanded]) assert.deepEqual(s.visible,states[s.expanded]);
    states[s.expanded]=s.visible;
  }
  validate(await js('snapshotRows()'),true);
  const image = () => js(`document.querySelector('[data-drawing-canvas]').toDataURL()`);
  const before=await image();
  const samples={collapse:[],expand:[]};
  for(let i=0;i<10;i++) {
    const expand=i%2===1;
    await press(icon);
    const ms=await js(`measureToggle('${expand}')`);
    await pause(200);
    const s=await js('snapshotRows()');
    assert.equal(s.clicks,i+1);
    validate(s,expand);
    assert.ok(s.committed > 0 && s.committed <= ms + 0.1, "Missing folder commit");
    samples[expand?'expand':'collapse'].push({ms,paints:s.paints,commitMs:s.committed});
  }
  assert.ok(await image()===before,'Artwork changed after folder toggles');
  if(process.env.QA_NO_REPAINT) {
    assert.ok([...samples.expand,...samples.collapse].every(s=>s.paints===0),'Unexpected stage repaint');
  }
  // Check actual menu contents after the timed run, including a second open.
  const menu = '[aria-controls=layer-options]';
  for (let cycle = 0; cycle < 2; cycle++) {
    await press(menu);
    await wait('layer menu controls', "!!document.querySelector('#layer-options:popover-open .layer-delete')");
    await press(menu);
    await wait('layer menu closed', "!document.querySelector('#layer-options:popover-open')");
  }
  function stats(rows) {
    const ms=rows.map(r=>r.ms).sort((a,b)=>a-b);
    return {medianMs:ms[2],maxMs:ms.at(-1),paints:rows.reduce((n,r)=>n+r.paints,0),samples:rows};
  }
  console.log(JSON.stringify({scene,bundle:await js("document.querySelector('script[src]').src.split('/').pop()"),
    expandedRows:open.length,collapsedRows:closed.length,visibleExpanded:states.true.length,
    visibleCollapsed:states.false.length,collapse:stats(samples.collapse),expand:stats(samples.expand)}));
}

if (!process.versions.electron) {
  launch().catch(e=>{console.error(e);process.exitCode=1});
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const file = process.env.QA_SHARED_FILE;
  assert.ok(file, 'Use node scripts/qa-folder79.cjs');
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
