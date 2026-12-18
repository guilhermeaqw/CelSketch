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
  const active = button(0).style.background;
  window.curveCalls = 0;
  const start = performance.now();
  for (let i = 1; i <= 40; i++) {
    const index = i % presets.length;
    button(index).click();
    show();
    if (selected !== presets[index].id || button(index).style.background !== active ||
        button((i - 1) % presets.length).style.background === active) throw Error('selection');
  }
  const result = { count: canvases.length, initialCalls, switchesMs: performance.now() - start,
    switchCalls: window.curveCalls, switchPaints: paints };
  paints = 0;
  flushSync(() => window.dispatchEvent(new Event('celsketch:image-loaded')));
  result.unrelatedPaints = paints;
  paints = 0;
  flushSync(() => sketchPaperImg.dispatchEvent(new Event('load')));
  result.paperPaints = paints;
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
  result.curvePaints = paints;
  result.penChanged = before !== pen.toDataURL();
  flushSync(() => editor.unmount());
  paints = 0;
  show('eraser');
  result.eraserPaints = paints;
  button(0).click();
  if (erased !== presets[0].id) throw Error('eraser selection');
  flushSync(() => root.unmount());
  return result;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { partition: 'gallery-test' } });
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
    bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'count-curve-calls', setup(builder) {
      builder.onLoad({ filter: /pressureCurves\.ts$/ }, ({ path }) => ({
        loader: 'ts', contents: fs.readFileSync(path, 'utf8').replace(
          /export function useOutputCurve[^{]+\{/, '$& window.curveCalls++;')
      }));
    } }]
  });
  const result = await win.webContents.executeJavaScript(bundle.outputFiles[0].text + '\nwindow.exercise()');
  console.log(result);
  assert.ok(result.count > 1 && result.initialCalls > 0);
  assert.equal(result.switchCalls, 0);
  assert.equal(result.switchPaints, 0);
  assert.equal(result.unrelatedPaints, 0);
  assert.equal(result.paperPaints, 1);
  assert.equal(result.curvePaints, 1);
  assert.ok(result.penChanged);
  assert.equal(result.eraserPaints, result.count);
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
