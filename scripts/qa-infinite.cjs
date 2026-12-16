// From CelSketch: electron scripts/qa-infinite.cjs (uses existing renderer and preload).
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-infinite-'));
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

// Sample the drawing surface itself so the DOM brush cursor cannot count as ink.
function inspect() {
  const canvas = document.querySelector('[data-drawing-canvas]');
  const infinite = document.querySelector('.scene-title')?.textContent.includes('Tela infinita');
  const zoom = document.querySelector('.stage-status')?.textContent.match(/Zoom:\s*([\d.e+-]+)%/);
  if (!canvas || !infinite || !zoom || !canvas.width) return null;
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
  const ctx = canvas.getContext('2d');
  const sx = canvas.width / r.width, sy = canvas.height / r.height;
  const strip = ctx.getImageData(0, Math.round((y - r.top - 16) * sy),
    canvas.width, Math.ceil(33 * sy));
  function gray(offset, dy) {
    const i = 4 * (Math.floor((16 + dy) * sy) * canvas.width + Math.floor((x - r.left + offset) * sx));
    return (strip.data[i] + strip.data[i + 1] + strip.data[i + 2]) / 3;
  }
  // The HUD rounds to whole percents. Leave more than 10 px for rounding at each edge.
  const edge = Math.round(960 * Number(zoom[1]) / 100);
  function probe(sign) {
    let paper = 0, ink = 0;
    for (let d = 13; d <= 28; d++) {
      const offset = sign * (edge + d);
      if (gray(offset, -14) > 210 && gray(offset, 14) > 210) paper++;
      for (let dy = -6; dy <= 6; dy++) {
        if (gray(offset, dy) < 180) { ink++; break; }
      }
    }
    return { paper, ink };
  }
  return { x, y, edge, room: Math.floor(r.width / 2), zoom: +zoom[1],
    width: canvas.width, height: canvas.height, left: probe(-1), right: probe(1) };
}

let win;
async function capture(name) {
  const image = await win.webContents.capturePage();
  assert(!image.isEmpty(), 'Empty screenshot');
  fs.writeFileSync(path.join(profile, name + '.png'), image.toPNG());
}

async function run() {
  win = new BrowserWindow({ width: 1280, height: 800, useContentSize: true, show: false,
    webPreferences: { backgroundThrottling: false, preload: path.join(root, 'dist-electron/preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const read = () => js('(' + inspect.toString() + ')()');
  const click = selector => until(() => js(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el || el.disabled) return false;
    el.click();
    return true;
  })()`), selector);
  win.showInactive();
  await win.loadFile(path.join(root, process.env.CELSKETCH_BENCH_DIR || 'dist', 'index.html'));
  await click('[data-welcome-new]');
  await click('[data-new-project-infinite]');
  await click('[data-new-project-create]');
  const initial = await until(read, 'drawing canvas');

  async function wheel(prev, deltaY) {
    wc.sendInputEvent({ type: 'mouseWheel', x: prev.x, y: prev.y, deltaX: 0, deltaY:-deltaY, canScroll: true });
    await until(async () => {
      const next = await read();
      return next && (next.zoom - prev.zoom) * deltaY < 0;
    }, 'wheel zoom from ' + prev.zoom);
    await pause(100);
    return read();
  }
  let before = initial;
  while (before.zoom > 24 || before.room < before.edge + 85) {
    assert(before.zoom > 10, 'No room outside paper');
    before = await wheel(before, 120);
  }
  await capture('01-before');
  assert(before.left.paper >= 14 && before.right.paper >= 14, JSON.stringify(before));
  const mouse = (type, dx) => wc.sendInputEvent({ type, x: before.x + dx, y: before.y,
    button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
  const end = before.edge + 48;
  mouse('mouseDown', 0);
  for (let i = 1; i <= 60; i++) {
    mouse('mouseMove', Math.round(end * i / 60));
    await pause(8);
  }
  await pause(150);
  await capture('02-drag');
  const drag = await read();
  assert.deepEqual([drag.width, drag.height], [initial.width, initial.height], 'Expanded before release');
  mouse('mouseUp', end);
  assert(drag.right.ink>=10,JSON.stringify(drag));
  async function verify(name) {
    await pause(350);
    const s = await read();
    await capture(name);
    console.log(name, s);
    assert.equal(s.width,initial.width); assert.equal(s.height,initial.height);
    assert(s.left.paper >= 14 && s.right.paper >= 14, 'Paper missing beyond original edges');
    assert(s.left.ink === 0 && s.right.ink >= 10, 'Missing or misplaced ink outside original paper');
    return s;
  }
  const expanded = await verify('03-expanded');
  const zoomed = await wheel(expanded, -120);
  const final = await verify('04-zoom');
  assert(final.zoom > expanded.zoom && final.zoom === zoomed.zoom);
  assert.equal(final.width, expanded.width, 'Zoom resized the document');
  const png = await js(`(() => {
    let result='';
    window.dispatchEvent(new CustomEvent('celsketch:export-view',{detail:c=>{result=c.toDataURL().slice(0,22)}}));
    return result;
  })()`);
  assert.equal(png,'data:image/png;base64,');
  const exportView=()=>js(`(()=>{let result;window.dispatchEvent(new CustomEvent('celsketch:export-view',{detail:c=>{result=c.toDataURL()}}));return result})()`);
  const beforePreview=await exportView();
  for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'G'});
  await pause(350);
  const center=()=>js("(()=>{const c=document.querySelector('[data-drawing-canvas]');return c.getContext('2d').getImageData(c.width/2,c.height/2+40,1,1).data[0]})()");
  const paper=await center();
  wc.sendInputEvent({type:'mouseMove',x:final.x-10,y:final.y});
  wc.sendInputEvent({type:'mouseMove',x:final.x,y:final.y+40});
  await until(async()=>await center()<paper-10,'bucket preview');
  assert((await exportView())===beforePreview,'Uncommitted preview leaked into PNG');
  for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'B'});
  await pause(250);
  let current=final;
  for(const step of [-1000,-1000,-1000,-1000]) current=await wheel(current,step);
  assert(current.zoom>800, 'zoom in');
  for(let i=0;i<9;i++) current=await wheel(current,1000);
  assert(current.zoom<1, 'zoom out');
  await click('.layer-entry .layer-trash');
  await pause(250);
  const alpha=await js(`(()=>{
    let value=-1;
    window.dispatchEvent(new CustomEvent('celsketch:export-view',{detail:c=>{
      value=c.getContext('2d').getImageData(0,0,1,1).data[3]
    }}));
    return value;
  })()`);
  assert.equal(alpha,0,'PNG should have transparent corners after deleting Background');
  console.log('PASS infinite canvas, release and wheel zoom');
}

setTimeout(() => { console.error('QA timeout'); app.exit(2); }, 45000);
app.whenReady().then(run).then(() => app.exit(0)).catch(async error => {
  console.error(error);
  if (win && !win.isDestroyed()) await capture('failure').catch(console.error);
  app.exit(1);
});
