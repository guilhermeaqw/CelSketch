'use strict';
// node scripts/qa-smudge-temporal.cjs [--fixture-only] [--brush=Nuvem] [--seconds=20] [--hz=120] [--rounds=30]
// QA_APP_ROOT points to a prebuilt editor directory or app.asar.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { source, point, measure } = require('./smudge-clock.cjs');
const { stats, summarize } = require('./smudge-stats.cjs');

function options(args) {
  const filters = { brush: ['Nuvem','Arrasto'], seconds: [20,60], hz: [120,240] };
  let rounds = 1;
  for (const arg of args) {
    if (arg === '--fixture-only') continue;
    if (/^--rounds=[1-9]\d*$/.test(arg)) {
      rounds = Number(arg.slice(9));
      assert(Number.isSafeInteger(rounds));
      continue;
    }
    const match = /^--(brush|seconds|hz)=(.+)$/.exec(arg);
    assert(match, 'Unexpected option ' + arg);
    const [, key, value] = match;
    filters[key] = filters[key].filter(v => String(v) === value);
    assert(filters[key].length, 'Invalid option ' + arg);
  }
  const scenarios = filters.brush.flatMap(brush => filters.seconds.flatMap(seconds =>
    filters.hz.map(hz => ({ brush, seconds, hz }))));
  return { scenarios, rounds, fixtureOnly: args.includes('--fixture-only') };
}

async function fixture() {
  const JSZip = require('jszip');
  const { selectionBytes } = require('./interaction/fixture.cjs');
  const zip = await JSZip.loadAsync(await selectionBytes(null, 58));
  const scene = JSON.parse(await zip.file('scene.json').async('string'));
  Object.assign(scene, { width: 2184, height: 1920, activeLayerId: scene.layers[2].id,
    name: 'Temporal smudge' });
  for (const layer of scene.layers) {
    for (const stroke of layer.frames[1]) {
      stroke.artLayer = 'LA';
      for (const p of stroke.points) {
        p.x *= scene.width / 1920;
        p.y *= scene.height / 1080;
      }
    }
  }
  for (const i of [8, 24, 40]) {
    Object.assign(scene.layers[i], { type: 'folder', collapsed: false, frames: {} });
    for (const child of scene.layers.slice(i+1,i+9)) child.parentId = scene.layers[i].id;
  }
  const target = scene.layers[2];
  target.opacity = 1;
  target.frames[1] = Array.from({length: 48}, (_,i) => {
    const x = 324 + i*32;
    return { id: 'band-' + i, tool: 'fill', artLayer: 'LA', opacity: 1, size: 1,
      color: ['#25549a','#eedd77','#cc3344'][i%3],
      points: [[x,500],[x+32,500],[x+32,1420],[x,1420]].map(([x,y]) => ({ x,y,pressure:1 })) };
  });
  zip.file('scene.json', JSON.stringify(scene), { date: new Date('2000-01-01T00:00:00Z') });
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function prepare(brush) {
  const query = selector => document.querySelector(selector);
  async function wait(check) {
    const deadline = performance.now()+45000;
    while (!check()) {
      if (performance.now()>deadline) throw Error('Timeout: '+check);
      await new Promise(r => setTimeout(r,100));
    }
  }
  await wait(() => document.querySelectorAll('.panel-layers .layer-entry').length === 58 &&
    query('[data-drawing-canvas]')?.width);
  const target = query('[data-move-layer="stress-1"] .layer-name');
  target.click();
  await wait(() => query('[data-move-layer="stress-1"][data-active=true]'));
  for (const [key,code] of [['5','Digit5'],['q','KeyQ']]) {
    for (const type of ['keydown','keyup']) {
      document.body.dispatchEvent(new KeyboardEvent(type,{key,code,bubbles:true,cancelable:true}));
      await new Promise(requestAnimationFrame);
    }
  }
  if (!query('[data-panel-tab="brushes"]') && !query('.brush-gallery-list')) {
    const view = query('[data-action="view"]');
    view.click();
    await new Promise(requestAnimationFrame);
    const panels = [...document.querySelectorAll('.dropdown-item')].find(el =>
      (el.firstElementChild || el).textContent.trim() === 'Pain\u00e9is');
    panels.click();
    await new Promise(requestAnimationFrame);
    query('[data-panel-toggle="brushes"][aria-checked=false]')?.click();
    await new Promise(requestAnimationFrame);
    view.click();
    await new Promise(requestAnimationFrame);
  }
  query('[data-panel-tab="brushes"][aria-pressed=false]')?.click();
  await new Promise(requestAnimationFrame);
  window.dispatchEvent(new CustomEvent('celsketch:brush-gallery',{detail:'borrar'}));
  const preset = () => [...document.querySelectorAll('.preset-sample')].find(b=>b.textContent.includes(brush));
  await wait(preset);
  preset().click();
  await wait(() => preset()?.getAttribute('aria-pressed') === 'true');
  await new Promise(r => setTimeout(r,1500));
}

function fingerprint() {
  const c = document.querySelector('[data-drawing-canvas]');
  const pixels = c.getContext('2d').getImageData((c.width-400)>>1,(c.height-240)>>1,400,240);
  let hash = 2166136261;
  for (const v of pixels.data) hash = Math.imul(hash ^ v,16777619);
  return hash;
}

async function exercise(app, win) {
  const config = JSON.parse(process.env.SMUDGE_CASE);
  const root = process.env.QA_APP_ROOT;
  const js = code => win.webContents.executeJavaScript(code);
  const errors = [], progress = [];
  let ended, stroke;
  const { ipcMain } = require('electron');
  ipcMain.on('log:stroke', (_,phase,values) => { if (phase === 'end') ended = values; });
  ipcMain.on('log:diagnostic', (_,name,values) => {
    if (name === 'stroke') stroke = values;
    if (name === 'progress') progress.push({ elapsedMs: values[1], points: values[2] });
  });
  win.webContents.on('console-message', (_,details,message) => {
    if (details?.level === 'error' || details === 3) errors.push(details?.message ?? message);
  });
  win.setContentSize(1920,1080);
  await win.loadFile(path.join(root,'dist/index.html'));
  await js('('+prepare+')('+JSON.stringify(config.brush)+')');
  const hash = () => js('('+fingerprint+')()');
  const before = await hash();
  const raw = await js('('+measure+')('+JSON.stringify(config)+','+source+','+point+')');
  assert.notEqual(await hash(), before, 'No visible change');
  assert.deepEqual(errors, []);
  assert.equal(ended?.[2], config.seconds*120, 'Editor did not finish all moves');
  assert(raw.moves.every(m => m.consumed), 'Editor skipped input samples');
  assert.equal(stroke?.[11], config.brush === 'Nuvem' ? 20 : 19, 'Wrong preset');
  const report = { config, version: require(path.join(root,'package.json')).version,
    electron: process.versions.electron, gpu: app.getGPUFeatureStatus().gpu_compositing,
    viewport: win.getContentSize(), progress, points: stroke?.[1],
    ...summarize(config,raw) };
  fs.writeFileSync(process.env.SMUDGE_REPORT,JSON.stringify(report));
}

function run(config, bytes) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'cs-smudge-'));
  try {
    const file = path.join(profile,'scene.celsketch');
    const report = path.join(profile,'report.json');
    fs.writeFileSync(file,bytes);
    const env = { ...process.env, QA_GRAPHICS83_FILE:file, SMUDGE_CASE:JSON.stringify(config),
      SMUDGE_REPORT:report, QA_FOREGROUND:'1', QA_DENSE_WIDTH:'' };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawnSync(require('electron'),[__filename,'--user-data-dir='+profile,'--pen','--memory'],
      { env, stdio:['ignore','ignore','inherit'], timeout:300000 });
    if (child.error) throw child.error;
    assert.equal(child.status,0,'Electron failed for '+JSON.stringify(config));
    return JSON.parse(fs.readFileSync(report,'utf8'));
  } finally {
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:5});
  }
}

async function main() {
  const { scenarios, rounds, fixtureOnly } = options(process.argv.slice(2));
  const bytes = await fixture();
  console.log(JSON.stringify({ fixtureSha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
    scenarios, rounds, root:process.env.QA_APP_ROOT, cpu:os.cpus()[0].model }));
  if (fixtureOnly) return;
  for (const scenario of scenarios) {
    const first = [], second = [];
    for (let round=1; round<=rounds; round++) {
      const report = run({ ...scenario, round },bytes);
      console.log(JSON.stringify(report));
      first.push(report.release.firstRafMs);
      second.push(report.release.secondRafMs);
    }
    console.log(JSON.stringify({ scenario, rounds, enoughForReleaseP95: rounds>=30,
      firstRafMs:stats(first), secondRafMs:stats(second) }));
  }
}

module.exports = { options, fixture };
if (process.versions.electron || require.main === module) {
  process.env.QA_APP_ROOT = path.resolve(process.env.QA_APP_ROOT || path.join(__dirname,'..'));
  // Reuse the invisible BrowserWindow, preload and bench-shell IPC registration.
  if (process.versions.electron) require('./qa-graphics83.cjs').electronMain(exercise,true);
  else main().catch(err => { console.error(err); process.exitCode=1; });
}
