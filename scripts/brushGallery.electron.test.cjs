const { app, BrowserWindow } = require('electron');
const { build } = require('esbuild');
const fs = require('node:fs');
const assert = require('node:assert/strict');

async function exercise() {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const presets = DEFAULT_BRUSHES;
  let selected = presets[0].id;
  let erased = presets[1].id;
  function show(tool = 'brush') {
    flushSync(() => root.render(React.createElement(BrushGalleryTab, {
      activeTool: tool, activeBrushPreset: selected, eraserPreset: erased,
      onSelectBrush: id => { selected = id; },
      onSelectEraser: id => { erased = id; }
    })));
  }
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  // Samples share a frame budget. Measure invalidations only after every
  // initial thumbnail has actually painted, including on software renderers.
  const samplesReady = async () => {
    const remaining = new Set(host.querySelectorAll('canvas'));
    for (const canvas of remaining)
      canvas.addEventListener('sample-ready', () => remaining.delete(canvas), { once:true });
    for (let i=0;remaining.size && i<20;i++) await nextFrame();
    if (remaining.size) throw Error('Missing brush samples: ' + remaining.size);
  };
  const button = index => host.querySelector('[title="' + presets[index].label + '"]');
  await Promise.all([lineSutImg, sketchSutImg, sketchPaperImg].map(img => img.decode()));
  window.curveCalls = 0;
  show();
  const canvases = [...host.querySelectorAll('canvas')];
  let paints = 0;
  for (const canvas of canvases) {
    const ctx = canvas.getContext('2d');
    const clear = ctx.clearRect.bind(ctx);
    ctx.clearRect = (...args) => { paints++; clear(...args); };
  }
  const initialCalls = window.curveCalls;
  const pressed = index => button(index).getAttribute('aria-pressed');
  if (pressed(0) !== 'true') throw Error('initial selection');
  window.curveCalls = 0;
  const start = performance.now();
  for (let i = 1; i <= 40; i++) {
    const index = i % presets.length;
    button(index).click();
    show();
    if (selected !== presets[index].id || pressed(index) !== 'true' ||
        pressed((i - 1) % presets.length) !== 'false') throw Error('selection');
  }
  const result = { count: canvases.length, initialCalls, switchesMs: performance.now() - start,
    switchCalls: window.curveCalls, switchPaints: paints };
  await samplesReady();
  paints = 0;
  flushSync(() => window.dispatchEvent(new Event('celsketch:image-loaded')));
  await nextFrame();
  result.unrelatedPaints = paints;
  paints = 0;
  const pen = button(presets.findIndex(p => p.id === 'sai_pen')).querySelector('canvas');
  const before = pen.toDataURL();
  const editor = createRoot(document.createElement('div'));
  let update;
  function PressureEditor() {
    update = usePressureCurve('sai_pen').update;
    return null;
  }
  flushSync(() => editor.render(React.createElement(PressureEditor)));
  flushSync(() => update([0, 0]));
  await nextFrame();
  result.curvePaints = paints;
  result.penChanged = before !== pen.toDataURL();
  flushSync(() => editor.unmount());
  // Pasta Antigos guarda o restante (inclui o Sketch com papel); sem pasta Borrar.
  const tab = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label);
  result.tabs = ['Padrão', 'Antigos', 'Borrar'].map(label => Boolean(tab(label)));
  flushSync(() => tab('Antigos').click());
  result.oldCount = host.querySelectorAll('canvas').length;
  for (const canvas of host.querySelectorAll('canvas')) {
    const ctx = canvas.getContext('2d');
    const clear = ctx.clearRect.bind(ctx);
    ctx.clearRect = (...args) => { paints++; clear(...args); };
  }
  await samplesReady();
  paints = 0;
  flushSync(() => sketchPaperImg.dispatchEvent(new Event('load')));
  await nextFrame();
  result.paperPaints = paints;
  // Q mostra os pincéis de borrar; B volta para a pasta Padrão.
  flushSync(() => window.dispatchEvent(new CustomEvent('celsketch:brush-gallery', { detail: 'borrar' })));
  if (tab('Padrão') || tab('Antigos')) throw Error('Painting categories visible while smudging');
  show('eraser');
  if (!tab('Padrão') || !button(1) || host.querySelector('[title="Arrasto"]')) throw Error('Q → E');
  show();
  result.blurShown = ['Arrasto','Nuvem','Pigmentos'].every(label => host.querySelector('[title="'+label+'"]')) &&
    !host.querySelector('[title="Esfumar Suave"]');
  flushSync(() => window.dispatchEvent(new CustomEvent('celsketch:brush-gallery', { detail: 'padrao' })));
  result.defaultCount = host.querySelectorAll('canvas').length;
  for (const canvas of host.querySelectorAll('canvas')) {
    const ctx = canvas.getContext('2d');
    const clear = ctx.clearRect.bind(ctx);
    ctx.clearRect = (...args) => { paints++; clear(...args); };
  }
  await samplesReady();
  paints = 0;
  show('eraser');
  await samplesReady();
  result.eraserPaints = paints;
  button(0).click();
  if (erased !== presets[0].id) throw Error('eraser selection');
  flushSync(() => root.unmount());
  return result;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { partition: 'gallery-test', backgroundThrottling:false } });
  await win.loadURL('data:text/html,<body></body>');
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import React from 'react';
      import { usePressureCurve } from './src/store/pressureCurves';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { BrushGalleryTab } from './src/components/rightpanel/BrushGalleryTab';
      import { DEFAULT_BRUSHES } from './src/utils/brushCatalog';
      import { lineSutImg, sketchSutImg, sketchPaperImg } from './src/utils/brushSurfaces';
      window.exercise = ${exercise};
    ` },
    bundle: true, write: false, outfile: "gallery.js", define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'count-curve-calls', setup(builder) {
      builder.onLoad({ filter: /pressureCurves\.ts$/ }, ({ path }) => ({
        loader: 'ts', contents: fs.readFileSync(path, 'utf8').replace(
          /export function useOutputCurve[^{]+\{/, '$& window.curveCalls++;')
      }));
    } }]
  });
  const js = bundle.outputFiles.find(file => file.path.endsWith('.js'));
  const css = bundle.outputFiles.find(file => file.path.endsWith('.css'));
  if (css) await win.webContents.insertCSS(css.text);
  const result = await win.webContents.executeJavaScript(js.text + '\nwindow.exercise()');
  console.log(result);
  assert.equal(result.count, 3, JSON.stringify(result));
  assert.ok(result.initialCalls > 0, JSON.stringify(result));
  assert.deepEqual(result.tabs, [true, true, false], JSON.stringify(result));
  assert.equal(result.oldCount, 11, JSON.stringify(result));
  assert.equal(result.blurShown, true, JSON.stringify(result));
  assert.equal(result.defaultCount, 3, JSON.stringify(result));
  assert.equal(result.switchCalls, 0, JSON.stringify(result));
  assert.equal(result.switchPaints, 0, JSON.stringify(result));
  assert.equal(result.unrelatedPaints, 0, JSON.stringify(result));
  assert.equal(result.paperPaints, 1, JSON.stringify(result));
  assert.equal(result.curvePaints, 1, JSON.stringify(result));
  assert.ok(result.penChanged, JSON.stringify(result));
  assert.equal(result.eraserPaints, result.count, JSON.stringify(result));
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
