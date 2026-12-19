const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

function compare({ createLayerPainter, cutTransformSelection, renderStroke, traceSelectionPath }) {
  const width = 96, height = 80;
  const surface = () => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
  const original = surface(), actual = surface(), expected = surface(), buffer = surface();
  original.fillStyle = '#9966ccaa';
  original.fillRect(0, 0, width, height);
  const layers = Array.from({ length: 8 }, (_, i) => ({ id: String(i), opacity: 1, frames: { 1: [{}] } }));
  const ring = (r, count) => Array.from({ length: count }, (_, i) => {
    const a = 2 * Math.PI * i / count;
    return { x: 44 + r * Math.cos(a), y: 40 + r * Math.sin(a) };
  });
  const polygons = [ring(31, 2048), ring(12, 64)];
  const clip = buffer.clip.bind(buffer);
  const paths = new Set();
  let clips = 0, differences = 0;
  buffer.clip = (...args) => {
    clips++;
    if (args[0] instanceof Path2D) paths.add(args[0]);
    clip(...args);
  };
  for (const inverted of [false, true]) {
    const cut = cutTransformSelection([], polygons, inverted, width, height, 'line', { id: 'ink' });
    cut.remember = () => {}; // Exclude idle PNG encoding.
    const items = new Map(layers.map(layer => [layer.id, cut]));
    const { bx, by, bw, bh } = cut;
    const x = bx + 5.25, y = by - 3.5;
    const transformQuad = { tl: { x, y }, tr: { x: x + bw, y }, bl: { x, y: y + bh }, br: { x: x + bw, y: y + bh } };
    const draw = createLayerPainter({
      scene: { layers, currentFrame: 1 }, bucket: {}, gesture: {}, selection: {},
      surfaces: {
        imageTick: 0,
        layerBitmapCacheRef: { current: new Map() },
        liveAdoptionRef: { current: null },
        adoptLiveBuffer: () => {}
      },
      transformState: { transformActive: true, transformCuts: { items, polygons, inverted }, transformQuad, transformOrigBounds: {} }
    }, {
      ordered: layers, canvasWidth: width, canvasHeight: height, layerBuffer: buffer.canvas,
      lctx: buffer, getCachedLayerBitmap: () => original.canvas
    });
    expected.clearRect(0, 0, width, height);
    expected.drawImage(original.canvas, 0, 0);
    renderStroke(expected, cut.eraseMask);
    expected.save();
    expected.translate(x - bx, y - by);
    traceSelectionPath(expected, polygons, inverted, width, height);
    expected.clip('evenodd');
    expected.drawImage(original.canvas, 0, 0);
    expected.restore();
    const reference = expected.getImageData(0, 0, width, height).data;
    for (const layer of layers) {
      actual.clearRect(0, 0, width, height);
      draw(actual, layer, 'source-over', true);
      const pixels = actual.getImageData(0, 0, width, height).data;
      for (let i = 0; i < pixels.length; i++) if (pixels[i] !== reference[i]) differences++;
    }
  }
  return { clips, paths: paths.size, differences };
}

app.whenReady().then(async () => {
  const source = buildSync({
    stdin: { resolveDir: process.cwd(), contents: `
      export { createLayerPainter } from './src/components/stage/createLayerPainter';
      export { cutTransformSelection } from './src/components/stage/transformSource';
      export { renderStroke } from './src/utils/canvasRenderer';
      export { traceSelectionPath } from './src/utils/selectionUtils';` },
    bundle: true, write: false, format: 'iife', globalName: 'paint', define: { 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const result = await win.webContents.executeJavaScript(source + '\n(' + compare + ')(paint)');
  console.log(result);
  assert.deepEqual(result, { clips: 16, paths: 2, differences: 0 });
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
