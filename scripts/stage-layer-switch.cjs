// node scripts/stage-layer-switch.cjs — isolated production CanvasStage in Electron.
const fs = require('node:fs');
const path = require('node:path');

// Use the interaction benchmark's actual project generator and panel clicks.
async function dense(store, mount, composition, measure, project) {
  let draws = 0;
  const draw = composition.prototype.draw;
  composition.prototype.draw = function (...args) {
    draws++;
    return draw.apply(this, args);
  };
  store.setState({
    layers: project.layers, activeLayerId: project.activeLayerId, selectedLayerIds: [project.activeLayerId],
    canvasWidth: project.width, canvasHeight: project.height, currentFrame: 1, totalFrames: 1,
    onionSkin: true, lightTable: false, zoom: 0.55, isPlaying: false, autoSaveEnabled: false
  });
  mount();
  await new Promise(resolve => setTimeout(resolve, 3000));
  const canvas = document.querySelector('[data-drawing-canvas]');
  const before = canvas.toDataURL();
  const count = draws;
  const { click, dispatch } = await measure(502);
  const report = { count, recompositions: draws - count, click, dispatch };
  if (!count) throw Error('missing scene');
  report.changed = canvas.toDataURL() !== before;
  const layer = project.layers.find(l => l.type === 'drawing' && !l.adjustment);
  const row = (id, patch) => ({ ...layer, id, name: id, frames: {}, parentId: undefined,
    background: false, clippingMask: false, ...patch });
  const wait = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  store.setState({
    activeLayerId: 'clip', selectedLayerIds: ['clip'],
    layers: [
      row('clip', { clippingMask: true, frames: { 2: [{}] } }),
      row('base', { visible: false, frames: { 2: [{}] } }),
      row('folder', { type: 'folder', collapsed: true }),
      row('empty', { parentId: 'folder' }),
      row('paper', { background: true })
    ]
  });
  await wait();
  const panel = document.querySelector('.panel-layers');
  if (panel.querySelector('.layer-base')?.dataset.base !== '↳ base') throw Error('hidden clipping base');
  panel.querySelector('[aria-controls=layer-options]').click();
  await wait();
  panel.querySelector('#layer-options button[aria-expanded]').click();
  await wait();
  const results = panel.querySelectorAll('.layer-empty-list button');
  if (results.length !== 1 || results[0].textContent !== 'empty') throw Error('empty layer list');
  results[0].click();
  await wait();
  if (store.getState().activeLayerId !== 'empty' || !panel.querySelector('[data-move-layer="empty"]')) {
    throw Error('empty layer not revealed');
  }
  report.layerPanel = 'passed';
  return report;
}

async function check(store, mount, flushSync, composition) {
  function expect(ok, label) {
    if (!ok) throw Error(label);
  }
  let draws = 0;
  const draw = composition.prototype.draw;
  composition.prototype.draw = function (...args) {
    draws++;
    return draw.apply(this, args);
  };
  const layers = Array.from({ length: 24 }, (_, i) => ({
    id: 'layer' + i, name: 'L' + i, type: 'drawing', visible: true, opacity: 1, locked: false,
    frames: { 1: [{
      id: 'mark' + i, tool: 'fill', artLayer: 'LA', size: 1, opacity: 1, color: '#223344',
      points: [{ x: 2, y: i * 5 }, { x: 60, y: i * 5 }, { x: 60, y: i * 5 + 4 }, { x: 2, y: i * 5 + 4 }]
    }] }
  }));
  store.setState({
    layers, activeLayerId: 'layer0', currentFrame: 1, canvasWidth: 640, canvasHeight: 480,
    panX: 0, panY: 0, zoom: 1, activeTool: 'brush', brushSize: 24, brushOpacity: 1,
    brushSmoothing: 0, activeColor: '#ef1321', onionSkin: true, onionPrev: 2, onionNext: 2, usePressure: false, activeBrushPreset: "sai_pen", lightTable: false,
    autoSaveEnabled: false, isPlaying: false, infiniteCanvas: false
  });
  mount();
  const wait = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await wait();
  await wait();
  const canvas = document.querySelector('[data-drawing-canvas]');
  const ctx = canvas.getContext('2d');
  const pixels = () => canvas.toDataURL();
  const select = id => flushSync(() => store.getState().setActiveLayer(id));
  const update = patch => flushSync(() => store.setState(patch));
  const before = pixels();
  const count = draws;
  expect(count > 0, 'initial paint missing');
  const timings = [];
  for (let i = 0; i < 50; i++) {
    const start = performance.now();
    select(i % 2 ? 'layer11' : 'layer5');
    timings.push(performance.now() - start);
  }
  await wait();
  expect(draws === count, 'idle switches recomposed ' + (draws - count) + ' times');
  expect(pixels() === before, 'idle pixels changed');

  function fire(type) {
    canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, button: 0,
      buttons: type === 'pointerup' ? 0 : 1, clientX: innerWidth / 2, clientY: innerHeight / 2
    }));
  }
  fire('pointerdown');
  await wait();
  const center = ctx.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
  expect(center[0] > center[1] + 50, 'first draft missing ' + [center, canvas.width, canvas.height, draws, window.__celsketchDrawing]);
  fire('pointerup');
  await wait();
  expect(store.getState().layers.every((l, i) => l.frames[1].length === (i === 11 ? 2 : 1)), 'wrong commit');
  const committed = pixels();
  canvas.dispatchEvent(new PointerEvent('pointermove', {
    pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, shiftKey: true,
    clientX: innerWidth / 2 + 100, clientY: innerHeight / 2 + 60
  }));
  await wait();
  expect(pixels() !== committed, 'line overlay missing');
  const overlayDraws = draws;
  select('layer7');
  expect(draws > overlayDraws, 'line overlay not cleared');
  expect(pixels() === committed, 'committed stroke changed after selection');

  function repaint(patch, label) {
    update(patch);
    const start = draws;
    select(store.getState().activeLayerId === 'layer7' ? 'layer11' : 'layer7');
    expect(draws > start, 'missed invalidation: ' + label);
  }
  repaint({ lightTable: true }, 'light table');
  const dimmed = pixels();
  select('layer7');
  expect(pixels() !== dimmed, 'light table pixels stale');
  const current = store.getState().layers;
  const withNext = current.map((l, i) => i ? l : { ...l, frames: { ...l.frames, 2: l.frames[1] } });
  repaint({ lightTable: false, onionSkin: true, layers: withNext }, 'onion skin');
  function reuse(patch, label) {
    update(patch);
    const start = draws;
    select(store.getState().activeLayerId === 'layer7' ? 'layer11' : 'layer7');
    expect(draws === start, 'unnecessary repaint: ' + label);
    const cached = pixels();
    update({ lightTable: true });
    update({ lightTable: false });
    expect(pixels() === cached, 'reused image differs from forced redraw: ' + label);
  }
  reuse({ onionNext: 0 }, 'next disabled');
  reuse({ onionNext: 2, layers: withNext.map((l, i) => i ? l : { ...l, visible: false }) }, 'hidden neighbor');
  reuse({ layers: withNext.map((l, i) => i ? l : { ...l, holdFrames: true }) }, 'hold');
  reuse({ layers: current.map(l => ({ ...l, celDurations: { 1: 3 } })), currentFrame: 2 }, 'same exposure');
  repaint({ layers: withNext, currentFrame: 2 }, 'previous drawing');
  repaint({ currentFrame: 1, onionSkin: false, hsvPreview: { h: 60, s: 0, v: 0 } }, 'color preview');
  const stack = store.getState().layers;
  const marked = flag => stack.map((l, i) => i === 3 ? { ...l, ...flag } : l);
  reuse({ hsvPreview: null, layers: marked({ maskLayerId: 'layer11' }) }, 'layer mask');
  const beforeClip = draws;
  update({ layers: marked({ clippingMask: true }) });
  expect(draws > beforeClip, 'clip edit skipped');
  const clipped = pixels();
  const held = draws;
  select('layer3');
  select('layer7');
  expect(draws === held && pixels() === clipped, 'clipped selection changed the canvas');
  update({ layers: stack.map((l, i) => i === 4 ? { ...l, type: 'folder', visible: false } : l) });
  const folderPixels = pixels();
  const folderDraws = draws;
  select('layer4');
  select('layer7');
  expect(draws === folderDraws && pixels() === folderPixels, 'folder selection changed the canvas');
  update({ layers: stack });
  const start = draws;
  update({ activeLayerId: 'layer8', zoom: 0.8 });
  expect(draws > start, 'simultaneous view change skipped');
  update({ activeTool: 'lasso', activeLayerId: 'layer0', selectedLayerIds: ['layer0','layer1','layer2','layer23'],
    layers: stack.map((l, i) => i === 2 ? { ...l, locked: true } : l), zoom: 1 });
  const toolDraws = draws;
  update({ activeTool: 'polylasso' });
  expect(draws === toolDraws, 'idle polygon tool recomposed');
  update({ activeTool: 'rectselect' });
  for (const [type, delta] of [['pointerdown', 0], ['pointermove', 90], ['pointerup', 90]]) {
    canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: 2, pointerType: 'mouse', isPrimary: true, bubbles: true, button: 0,
      buttons: type === 'pointerup' ? 0 : 1, clientX: innerWidth / 2 - 320 + delta, clientY: innerHeight / 2 - 240 + delta
    }));
    await wait();
  }
  expect(store.getState().activeSelectionPolys?.length, 'missing rectangle');
  expect(document.querySelector('[data-selection-outline] path'), 'missing independent outline');
  const original = store.getState().layers;
  const key = async key => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: key === 't' || key === 'h', bubbles:true }));
    await wait();
  };
  const beforeHide = store.getState();
  await key('h');
  expect(!document.querySelector('[data-selection-outline],.selection-bar'), 'Ctrl+H left selection UI visible');
  expect(store.getState().activeSelectionPolys === beforeHide.activeSelectionPolys, 'Ctrl+H lost mask');
  await key('h');
  expect(document.querySelector('[data-selection-outline] path') && document.querySelector('.selection-bar'), 'Ctrl+H failed to restore');
  expect(store.getState().undoStack === beforeHide.undoStack && store.getState().layers === original, 'Ctrl+H edited document');
  await key('t');
  await key('Escape');
  expect(store.getState().layers === original && store.getState().activeSelectionPolys?.length, 'cancel lost selection');
  const history = store.getState().undoStack;
  update({ selectedLayerIds: ['layer23'], activeLayerId: 'layer23' });
  await key('t');
  await key('ArrowRight');
  await key('Enter');
  expect(store.getState().layers === original && store.getState().undoStack === history, 'empty cut changed history');
  expect(store.getState().activeSelectionPolys?.length, 'empty cut lost selection');
  update({ selectedLayerIds: ['layer0','layer1','layer2','layer23'], activeLayerId: 'layer0' });
  await key('t');
  await key('ArrowRight');
  await key('Enter');
  const moved = store.getState().layers;
  const movedPixels = pixels();
  expect(moved[0].frames[1][2].imageX === moved[0].frames[1][1].points[0].x + 1, 'wrong move distance');
  expect(moved.every((l,i) => i < 2 ? l.frames[1].length === 3 : l === original[i]), 'wrong transform targets');
  store.getState().undo();
  await wait();
  expect(store.getState().layers.every((l,i) => l.frames[1].length === original[i].frames[1].length), 'undo split');
  store.getState().redo();
  await wait();
  expect(pixels() === movedPixels, 'redo changed committed pixels');
  timings.sort((a, b) => a - b);
  return { initialDraws: count, switches: timings.length, p95: timings[47], peak: timings[49] };
}

async function launch() {
  const stress = process.argv.includes('--dense');
  const { measureLayerSelection } = require('./interaction/select-layers.cjs');
  let project;
  if (stress) {
    const bytes = await require('./interaction/fixture.cjs').selectionBytes(null, 502);
    project = await (await require('jszip').loadAsync(bytes)).file('scene.json').async('string');
  }
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'stage-switch-'));
  try {
    require('esbuild').buildSync({
      stdin: { resolveDir: path.resolve(__dirname, '..'), contents: `
        import {createRoot} from 'react-dom/client';
        import {flushSync} from 'react-dom';
        import {createElement} from 'react';
        import {CanvasStage} from './src/components/CanvasStage';
        import {useHarmonyStore} from './src/store/useHarmonyStore';
        import {LiveComposition} from './src/components/canvas/liveComposition';
        import {IllustrationShelf} from './src/components/IllustrationShelf';
        const root = createRoot(document.body.firstElementChild);
        const mount = () => root.render(createElement(CanvasStage, {onOpenWheel: () => {}}));
        window.run = () => ${stress} ? (${dense.toString()})(useHarmonyStore, () => {
          mount();
          createRoot(document.getElementById('panel')).render(createElement(IllustrationShelf));
        }, LiveComposition, (${measureLayerSelection.toString()}), ${project || 'null'}) : (${check.toString()})(useHarmonyStore, mount, flushSync, LiveComposition);
      ` },
      bundle: true, jsx: 'automatic', outfile: path.join(dir, 'qa.js'),
      define: { 'process.env.NODE_ENV': '"production"' }
    });
    fs.writeFileSync(path.join(dir, 'index.html'), '<link rel="stylesheet" href="qa.css"><body style="display:flex;margin:0"><div style="display:flex;flex:1;height:100vh"></div><div id="panel"></div><script src="qa.js"></script>');
    const child = require('node:child_process').spawnSync(require('electron'), [__filename, dir],
      { stdio: 'inherit', windowsHide: true, timeout: 120000 });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

if (!process.versions.electron) {
  launch().catch(error => { console.error(error); process.exitCode = 1; });
} else {
  const { app, BrowserWindow } = require('electron');
  const dir = process.argv[2];
  for (const key of ['userData', 'sessionData']) app.setPath(key, dir);
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1850, height: 980, useContentSize: true, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
    win.webContents.on('console-message', (_, level, msg) => { if (level >= 3) console.error(msg); });
    await win.loadFile(path.join(dir, 'index.html'));
    const report = await win.webContents.executeJavaScript('window.run()');
    if (report.click) {
      const { summarize } = require('./interaction/select-layers.cjs');
      console.log({ layerPanel: report.layerPanel, changed: report.changed, recompositions: report.recompositions, click: summarize(report.click), dispatch: summarize(report.dispatch) });
      if (report.changed) throw Error('changed scene');
      if (report.recompositions) throw Error('Unexpected recomposition on dense stack');
    } else console.log(report);
    app.exit(0);
  }).catch(error => { console.error(error); app.exit(1); });
}
