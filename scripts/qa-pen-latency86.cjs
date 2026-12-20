// node scripts/qa-pen-latency86.cjs [--layers=502] [--long] [--rounds=N]
// --post enables vignette 25. --navigator opens the Navigator panel.
// --matrix runs all four combinations in separate Electron profiles.
// QA_APP_ROOT may select another asar or extracted build for comparison.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const published = path.resolve(__dirname, '../release-celsketch/win-unpacked/resources/app.asar');
const root = path.resolve(process.env.QA_APP_ROOT || published);
process.env.QA_APP_ROOT = root;
if (!process.argv.some(a => a.startsWith('--layers='))) process.argv.push('--layers=502');
const layers = Number(process.argv.find(a => a.startsWith('--layers=')).slice(9));
const { launch, electronMain, targets } = require('./qa-graphics83.cjs');
// launch forwards layers and environment, but not custom switches.
const flag = name => process.argv.includes('--' + name);
const config = process.versions.electron ? JSON.parse(process.env.QA_PEN_CONFIG) : {
  moves: flag('long') ? 240 : 24,
  rounds: Number(process.argv.find(a => a.startsWith('--rounds='))?.slice(9) ?? (flag('long') ? 5 : 20)),
  binary: flag('binary'), monitor: flag('monitor'), post: flag('post'), navigator: flag('navigator')
};
const { rounds, moves } = config;
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 50, 'Expected 1–50 rounds');

async function configure({ post, navigator, binary }) {
  const find = (selector, label) => [...document.querySelectorAll(selector)]
    .find(el => (el.firstElementChild || el).textContent.trim() === label);
  async function click(button) {
    button.click();
    await new Promise(requestAnimationFrame);
  }
  const paper = document.querySelector('[data-move-layer="background"] .layer-name');
  if (paper && post && document.querySelector('[data-move-layer=effects]')) await click(paper);
  const filters = find('.menu-btn', 'Filtros');
  await click(filters);
  await click(find('.dropdown-item', 'Efeitos'));
  const status = find('.dropdown-item', 'Pós-produção').lastElementChild.textContent.trim();
  if (status !== (post ? 'Ativa' : '')) throw Error('Unexpected post status: ' + status);
  await click(filters);
  const view = document.querySelector('[data-action="view"]');
  await click(view);
  await click(find('.dropdown-item', 'Painéis'));
  const brushes=document.querySelector('[data-panel-toggle="brushes"]');
  if(binary && brushes?.getAttribute('aria-checked')==='false') await click(brushes);
  const toggle = document.querySelector('[data-panel-toggle="navigator"]');
  if (toggle.getAttribute('aria-checked') !== String(navigator)) await click(toggle);
  if (toggle.getAttribute('aria-checked') !== String(navigator)) throw Error('Navigator toggle failed');
  await click(view);
  if(binary) {
    const tab=document.querySelector('[data-panel-tab="brushes"]');
    if(tab?.getAttribute('aria-pressed')==='false')await click(tab);
    const brush=document.querySelector('[title="Caneta Binária"]');
    if(!brush) throw Error([...document.querySelectorAll('button')].filter(e=>/Pinc|Canet|Brush/.test(e.title+e.textContent)).map(e=>e.outerHTML.slice(0,120)).join('|').slice(0,500));
    await click(brush);
  }
  const deadline = performance.now() + 15000;
  while (true) {
    const nav = document.querySelector('.panel-navigator canvas');
    if (navigator ? nav?.offsetWidth && nav.getAttribute('aria-busy') === 'false' : !nav) return;
    if (performance.now() > deadline) throw Error('Navigator not ready');
    await new Promise(r => setTimeout(r, 80));
  }
}

// Executed entirely in the renderer. No IPC or pixel readback during timing.
async function benchmark(moves, binary, dense) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const frame = () => new Promise(requestAnimationFrame);
  const canvas = document.querySelector('[data-drawing-canvas]');
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const w = Math.ceil(96 * canvas.width / rect.width);
  const h = Math.ceil(32 * canvas.height / rect.height);
  const pixels = () => ctx.getImageData((canvas.width-w)>>1, (canvas.height-h)>>1, w, h).data;
  const baseline = pixels();
  function changed() {
    const data = pixels();
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i]-baseline[i]) + Math.abs(data[i+3]-baseline[i+3]) > 20) n++;
    }
    return n;
  }
  async function stroke(erase) {
    function send(type, i) {
      const up = type === 'pointerup';
      const event = new PointerEvent(type, {
        pointerId: 91, pointerType: 'pen', isPrimary: true, bubbles: true, cancelable: true,
        buttons: up ? 0 : erase ? 32 : 1, button: type === 'pointermove' ? -1 : erase ? 5 : 0,
        pressure: up ? 0 : .8, clientX: binary ? x-200+400*i/moves : x - 36 + 3 * (24 - Math.abs(24 - i % 48)), clientY: y
      });
      canvas.dispatchEvent(event);
    }
    let previous;
    async function timed(type, i) {
      const sample = {};
      const start = performance.now();
      if (type === 'pointermove') sample.gap = start - previous;
      previous = start;
      send(type, i);
      sample.dispatch = performance.now() - start;
      // Two rAF callbacks give the editor a paint opportunity, not a display timestamp.
      await frame();
      await frame();
      sample.raf2 = performance.now() - start;
      return sample;
    }
    await sleep(60);
    const visual=[];
    let last=performance.now(), raf;
    function tick(){
      const now=performance.now();
      visual.push(now-last);
      last=now;
      raf=requestAnimationFrame(tick);
    }
    if(dense) raf=requestAnimationFrame(tick);
    const pointerdown = await timed('pointerdown', 0);
    const pending = [];
    const queue = [];
    await window.qaMoves(moves, (index,delay) => {
      queue.push(delay);
      pending.push(timed('pointermove', index));
    });
    const pointerup = await timed('pointerup', moves);
    const pointermove = await Promise.all(pending);
    if(dense) cancelAnimationFrame(raf);
    const upAt = performance.now();
    await sleep(100);
    return { visual, queue, coverage:document.querySelector('[data-tiles]')?.textContent, afterUpDelay: Math.max(0,performance.now()-upAt-100), pointerdown, pointermove, pointerup, pixels: changed() };
  }
  const status = () => ({focus:document.hasFocus(),visibility:document.visibilityState,
    width:canvas.width, height:canvas.height, connected:canvas.isConnected});
  window.qaPair = async () => {
    const initial = status();
    const active = document.querySelector('.layer-entry[data-active=true]')?.dataset.moveLayer;
    const before = changed();
    const brush = await stroke(false);
    const eraser = await stroke(true);
    return { before, brush, eraser, active, initial, final:status() };
  };
  return { width: canvas.width, height: canvas.height, x, y };
}

function stats(samples, key) {
  const values = samples.map(({ event, round, move }) => ({ ms: event[key], round, move }));
  assert.ok(values.length && values.every(v => Number.isFinite(v.ms) && v.ms >= 0), key);
  const rounded = ms => +ms.toFixed(2);
  const first = rounded(values[0].ms);
  values.sort((a, b) => a.ms - b.ms);
  const quantile = p => rounded(values[Math.ceil(values.length * p) - 1].ms);
  const worst = values.slice(-3).reverse().map(v => ({ ...v, ms: rounded(v.ms) }));
  return { count: values.length, first, p50: quantile(.5), p95: quantile(.95), max: quantile(1), worst };
}

function summarize(pairs, startRound) {
  const ms = {};
  for (const tool of ['brush', 'eraser']) {
    const events = ms[tool] = {};
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      const moving = type === 'pointermove';
      const samples = pairs.flatMap((pair, index) => {
        const data = pair[tool][type];
        const list = moving ? data : [data];
        assert.equal(list.length, moving ? moves : 1);
        return list.map((event, i) => ({ event: moving ? {...event, queue:pair[tool].queue[i]} : event,
          round: startRound + index, move: moving ? i + 1 : undefined }));
      });
      events[type] = { dispatch: stats(samples, 'dispatch'), raf2: stats(samples, 'raf2') };
      if (moving) {
        // Down waits two frames, so exclude down-to-first from inter-move gaps.
        events[type].gap = stats(samples.filter(s => s.move > 1), 'gap');
        console.log('InputQueueP95ms',layers,tool,stats(samples,'queue').p95);
      }
    }
  }
  return ms;
}

async function exercise(app, win) {
  if (config.monitor) require(path.join(root,'dist-electron/monitor.js')).registerMonitor();
  const wc = win.webContents;
  let phase = 'load';
  const js = async code => {
    const timer = setTimeout(() => {
      console.error('Renderer stalled:', phase, code.slice(0, 48));
      app.exit(1);
    }, 90000);
    try { return await wc.executeJavaScript(code); }
    finally { clearTimeout(timer); }
  };
  const errors = [];
  wc.on('console-message', (_, details, legacyMessage) => {
    const message = details?.message ?? legacyMessage;
    if (details?.level === 'error' || details === 3) errors.push(message);
    if (message?.startsWith('Dense stroke')) console.log(message);
  });
  await win.loadFile(path.join(root, 'dist/index.html'));
  win.show();
  win.focus();
  wc.focus();
  const dense = Number(process.env.QA_DENSE_WIDTH || 0);
  phase = 'dimensions';
  if (dense) console.log('Dense phase', phase);
  const ready = "document.querySelectorAll('.panel-layers .layer-entry').length === " +
    layers + (dense ? " && document.body.innerText.includes('" + dense + "×" + (dense*9/16) + "')" : ' && (' + targets + ')()');
  const deadline = Date.now() + 45000;
  while (!await js(ready)) {
    assert.ok(Date.now() < deadline, 'Missing expected canvas dimensions or targets or layers');
    await new Promise(r => setTimeout(r, 120));
  }
  // Pin the historical 55% stroke scale on both builds. Fit-to-window
  // otherwise shrinks the test nib below one pixel on the 10K fixture.
  await js("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'5',code:'Digit5',bubbles:true,cancelable:true}))");
  phase = 'configure';
  if (dense) console.log('Dense phase', phase);
  await js('(' + configure + ')(' + JSON.stringify(config) + ')');
  await new Promise(r => setTimeout(r, 1500));
  phase = 'benchmark';
  if (dense) console.log('Dense phase', phase);
  const stage = await js('(' + benchmark + ')(' + moves + ',' + !!config.binary + ',' + dense + ')');
  console.log(JSON.stringify({ root, layers, config, stage, electron: process.versions.electron,
    acceleration: app.getGPUFeatureStatus() }));
  await js('(' + require('./pen-clock.cjs') + ')()');
  const pairs = [];
  const frameGaps = [], visualGaps=[], dispatch=[], delays=[];
  const idle = dense && await js(`(async () => {
    const samples = [];
    let previous;
    for (let i=0; i<=60; i++) {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      if (i) samples.push(now-previous);
      previous=now;
    }
    return samples;
  })()`);
  if (config.monitor) await js(`document.body.dispatchEvent(new KeyboardEvent('keydown',{
    key:'F9',code:'F9',bubbles:true,cancelable:true
  }))`);
  let firstPair;
  for (let i = 0; i <= rounds; i++) {
    phase = 'stroke ' + i;
    if (dense) console.log('Starting dense stroke pair',i);
    const pair = await js('window.qaPair()');
    if (config.monitor) {
      const tiles = await js("document.querySelector('[data-tiles]')?.innerText");
      console.log(JSON.stringify({ tiles }));
    }
    const ms = summarize([pair], i);
    if (!i) firstPair = ms;
    const compact = tool => ({ ...pair[tool], pointermove: ms[tool].pointermove });
    console.log(JSON.stringify({ config, round: i, initial:pair.initial, final:pair.final, active: pair.active, before: pair.before,
      brush: compact('brush'), eraser: compact('eraser') }));
    assert.deepEqual(errors, []);
    assert.ok(pair.brush.pixels > pair.before && pair.eraser.pixels < pair.brush.pixels,
      'Expected brush to add ink and stylus eraser to remove it');
    if (dense) for (const tool of ['brush','eraser']) {
      delays.push(...pair[tool].queue);
      dispatch.push(...pair[tool].pointermove.map(m=>m.dispatch));
      visualGaps.push(...pair[tool].visual);
      frameGaps.push(...pair[tool].pointermove.slice(1).map(m=>m.gap));
    }
    if (i) pairs.push(pair);
  }
  if (dense) {
    const metrics = require('./dense-budget.cjs')(idle,visualGaps,frameGaps,dispatch,delays);
    console.log(JSON.stringify({dense,...metrics}));
    if (!metrics.pass) {
      console.log('::error title=Dense budget::' + JSON.stringify(metrics));
      assert.ok(metrics.pass, 'Dense painting exceeded latency limits');
    }
  }
  console.log(JSON.stringify({ result: 'PASS', layers, rounds, config, warmupPairs: 1,
    firstPair, ms: summarize(pairs, 1) }));
}

async function main() {
  if (!flag('fixture-only') && fs.statSync(root).isFile()) {
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(root)).digest('hex');
    console.log(JSON.stringify({ sha256 }));
  }
  const scenarios = flag('matrix')
    ? [false, true].flatMap(post => [false, true].map(navigator => ({ ...config, post, navigator })))
    : [config];
  for (const scenario of scenarios) {
    // selectionBytes reads --post directly in the Node parent.
    process.argv = process.argv.filter(a => a !== '--post');
    if (scenario.post) process.argv.push('--post');
    process.env.QA_PEN_CONFIG = JSON.stringify(scenario);
    console.log(JSON.stringify({ scenario }));
    await launch(__filename);
    if (process.exitCode) break;
  }
}

if (process.versions.electron) electronMain(exercise);
else main().catch(error => { console.error(error); process.exitCode = 1; });
