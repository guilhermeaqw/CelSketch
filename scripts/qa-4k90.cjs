// Windows: .\node_modules\.bin\electron.cmd scripts\qa-4k90.cjs
// Optional --hd runs the same checks at 1080p as a control.
const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');

function exercise(TileBackdrop, renderStroke, width, height) {
  const backdrop = new TileBackdrop();
  const budget = 64 * 1024 ** 2;
  function surface(options) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas.getContext('2d', options);
  }
  const actual = surface(), expected = surface(), scratch = surface();
  // Keep repeated readbacks off the compositing surfaces.
  const reader = surface({ willReadFrequently: true });
  function read(ctx) {
    reader.clearRect(0, 0, width, height);
    reader.drawImage(ctx.canvas, 0, 0);
    return reader.getImageData(0, 0, width, height).data;
  }

  function pen(id, color, x, y, slope = 1) {
    return {
      id, color, size: 24, opacity: 1, smoothing: 0, tool: 'brush',
      preset: 'sai_pen', artLayer: 'LA', swatchId: id,
      points: [-36, -18, 0, 18, 36].map((dx, i) => ({
        x: x + dx, y: y + slope * dx, pressure: 1, elapsedMs: i * 8
      }))
    };
  }
  function layer(id, strokes, opacity = 1) {
    return {
      id, name: id, type: 'drawing', visible: true, locked: false, solo: false,
      opacity, tagColor: '#123456', nodeX: 0, nodeY: 0, frames: { 1: strokes }
    };
  }
  const active = layer('active', [pen('excluded', '#ff00ff', 100, 100)]);
  const front = layer('front', [pen('cross', '#ec5233', 1024, 512)], 0.5);
  const rear = layer('rear', [
    pen('under', '#1945ac', 1024, 512, -1),
    pen('corner', '#2c9251', width - 8, height - 8)
  ]);
  const distant = layer('distant', [pen('edge', '#543794', width - 128, 128)], 0.75);
  const empty = layer('empty', []);
  const initial = [active, front, empty, distant, rear];

  // Independent full-frame Canvas2D replay. Only the brush rasterizer is shared.
  function replay(layers) {
    expected.clearRect(0, 0, width, height);
    for (let i = layers.length - 1; i >= 1; i--) {
      const row = layers[i];
      if (!row.visible) continue;
      scratch.clearRect(0, 0, width, height);
      for (const stroke of row.frames[1]) renderStroke(scratch, stroke);
      expected.globalAlpha = row.opacity;
      expected.drawImage(scratch.canvas, 0, 0);
    }
    expected.globalAlpha = 1;
    return read(expected);
  }

  const passed = [], failures = [];
  function check(name, layers) {
    const label = width + 'x' + height + ' ' + name;
    if (!backdrop.ownsPixels(actual)) actual.clearRect(0, 0, width, height);
    const share = { layers, frame: 1, ready: () => true };
    if (!backdrop.paint(actual, [...layers].reverse(), share, budget))
      throw Error(label + ': TileBackdrop.paint returned false (64 MiB), fallback forbidden');
    const want = replay(layers), got = read(actual);
    if ([expected, scratch, actual, reader].some(ctx => ctx.isContextLost()))
      throw Error(label + ': lost 2D context');
    if (name === 'initial') {
      const alpha = (x, y) => want[4 * (y * width + x) + 3];
      if (alpha(100, 100) || alpha(1024, 512) !== 255 ||
          !alpha(width - 1, height - 1) || !(alpha(1042, 530) > 0 && alpha(1042, 530) < 255))
        throw Error(label + ': invalid oracle coverage');
    }
    let mismatches = 0, first;
    const a = new Uint32Array(got.buffer), b = new Uint32Array(want.buffer);
    for (let p = 0; p < b.length; p++) {
      if (a[p] === b[p] || ++mismatches > 1) continue;
      const start = p * 4;
      const rgba = bytes => bytes.subarray(start, start + 4).join(',');
      first = label + ' (' + (p % width) + ',' + Math.floor(p / width) +
        ') expected RGBA ' + rgba(want) + ', got ' + rgba(got);
    }
    if (mismatches) failures.push(first + ' mismatched pixels: ' + mismatches);
    else passed.push(name);
  }

  const extra = pen('append', '#e7ad12', width - 256, height - 256);
  const edited = { ...front, frames: { 1: [...front.frames[1], extra] } };
  const revision = [active, edited, empty, distant, rear];
  const moved = { ...rear, frames: { 1: [
    rear.frames[1][0], pen('corner', '#2c9251', 256, height - 128)
  ] } };
  try {
    check('initial', initial);
    check('unchanged', initial);
    check('append', revision);
    check('move rear', [active, edited, empty, distant, moved]);
    check('opacity', [active, { ...edited, opacity: 0.25 }, empty, distant, moved]);
    check('hide', [active, { ...edited, visible: false }, empty, distant, moved]);
    check('undo', initial);
    check('redo', revision);
    check('transparent', [active, empty]);
    backdrop.clear();
    check('rebuild', initial);
    if (failures.length) throw Error([passed.length + ' passed', ...failures].join('\n'));
    return passed;
  } finally {
    backdrop.clear();
    for (const ctx of [actual, expected, scratch, reader]) ctx.canvas.width = 0;
  }
}

app.whenReady().then(async () => {
  const [width, height] = process.argv.includes('--hd') ? [1920, 1080] : [3840, 2160];
  const win = new BrowserWindow({ show: false, webPreferences: { partition: 'qa-4k90' } });
  const code = buildSync({
    stdin: { resolveDir: path.resolve(__dirname, '..'), contents: `
      import { TileBackdrop } from './src/components/canvas/tileBackdrop';
      import { renderStroke } from './src/utils/strokePainter';
      window.runQA4 = () => (${exercise.toString()})(TileBackdrop, renderStroke, ${width}, ${height});
    ` },
    bundle: true, write: false
  }).outputFiles[0].text;
  await win.loadURL('about:blank');
  // Let the bundled dynamic import in TileBackdrop settle before the first paint.
  await win.webContents.executeJavaScript(code);
  const passed = await win.webContents.executeJavaScript('try { window.runQA4() } catch (e) { String(e.stack) }');
  if (!Array.isArray(passed)) throw Error(passed);
  console.log(width + 'x' + height, passed.length, 'RGBA comparisons passed:', passed.join(', '));
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
