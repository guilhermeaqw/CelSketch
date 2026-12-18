const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

async function verify(get, projectData, paperColor, renderFrameToCanvas, createLayerPainter) {
  const drawing = { id: 'layer-1', name: 'Ink', type: 'drawing', visible: true, opacity: 1, frames: { 1: [] } };
  const bg = { ...drawing, id: 'layer-3', name: 'Background' };
  const load = (layers, layerPaper) => {
    get().loadProjectData({ layers, layerPaper, width: 16, height: 16, totalFrames: 3 }, null);
  };
  const canvas = document.createElement('canvas');
  const read = document.createElement('canvas').getContext('2d');
  async function check(label, expected, frame = 1) {
    const state = get();
    const color = paperColor(state, frame);
    if (!expected && color !== null) throw Error(label + ' expected null paper');
    renderFrameToCanvas(canvas, state.layers, frame, 16, 16, color, true, state.postProcess);
    const png = await createImageBitmap(await new Promise(resolve => canvas.toBlob(resolve, 'image/png')));
    read.clearRect(0, 0, 16, 16);
    read.drawImage(png, 0, 0);
    png.close();
    const pixel = read.getImageData(1, 1, 1, 1).data;
    if (Math.abs(pixel[3] - expected) > 1 || (expected && pixel[0] !== 255)) {
      throw Error(label + ' unexpected PNG pixel ' + pixel);
    }
  }

  const ink = { ...drawing, frames: { 1: [{
    id: 'black', tool: 'line', color: '#000000', size: 6, opacity: 1,
    points: [{ x: 0, y: 8 }, { x: 16, y: 8 }]
  }] } };
  const white = { ...bg, background: true };
  function sample(layers, expected) {
    load(layers, true);
    const state = get();
    renderFrameToCanvas(canvas, state.layers, 1, 16, 16, paperColor(state), false);
    const pixel = canvas.getContext('2d').getImageData(8, 8, 1, 1).data;
    if (Math.abs(pixel[0] - expected) > 1 || pixel[3] !== 255)
      throw Error('Expected gray ' + expected + ', got ' + pixel);
  }
  sample([ink, white], 0);
  sample([white, ink], 255);
  sample([{ ...white, opacity: 0.5 }, ink], 128);
  sample([{ ...white, visible: false }, ink], 0);
  const moved = { ...white, opacity: 0.5 };
  const blank = document.createElement('canvas');
  blank.width = blank.height = 16;
  const paint = createLayerPainter({
    scene: { layers: [moved, ink], currentFrame: 1, orderedPaperId: moved.id },
    bucket: {}, gesture: {}, transformState: {}, surfaces: {}, selection: {}
  }, {
    ordered: [ink, moved], canvasWidth: 16, canvasHeight: 16,
    getCachedLayerBitmap: () => blank
  });
  read.fillStyle = '#000';
  read.fillRect(0, 0, 16, 16);
  paint(read, moved, 'source-over', false);
  if (Math.abs(read.getImageData(8, 8, 1, 1).data[0] - 128) > 1)
    throw Error('Editor did not composite the moved paper');
  if (blank.getContext('2d').getImageData(8, 8, 1, 1).data[3])
    throw Error('Editor modified cached ink');

  get().createWarmupScene();
  const warmup = get();
  if (!warmup.layers.at(-1).background || warmup.activeLayerId !== 'layer-warmup-draw')
    throw Error('Warmup order or selection');
  for (let frame = 1; frame <= 5; frame++)
    if (paperColor(warmup, frame) !== 'rgba(255,255,255,1)') throw Error('Warmup paper');

  load([drawing]);
  await check('legacy without BG', 0);
  const saved = JSON.parse(JSON.stringify(projectData(get())));
  if (!saved.layerPaper) throw Error('missing migration flag');
  get().loadProjectData(saved, null);
  await check('reopened without BG', 0);
  load([drawing], false);
  await check('previously resaved legacy', 0);
  load([]);
  await check('empty document', 0);
  load([drawing, bg]);
  await check('legacy Background', 255);
  if (bg.background !== undefined) throw Error('mutated source');
  get().loadProjectData(JSON.parse(JSON.stringify(projectData(get()))), null);
  await check('reopened legacy Background', 255);
  load([{ ...bg, name: 'Fundo', opacity: 0.5 }], false);
  await check('legacy partial paper', 128);
  load([{ ...bg, background: false }]);
  await check('explicitly ordinary drawing', 0);
  load([bg, drawing]);
  await check('ordinary drawing above bottom layer', 0);
  load([{ ...bg, name: 'BG', visible: false }]);
  await check('hidden legacy BG', 0);
  load([bg], true);
  await check('modern drawing named Background', 0);
  load([{ ...drawing, background: true, keyframes: { 1: { opacity: 1 }, 3: { opacity: 0 } } }]);
  await check('explicit paper', 255);
  await check('animated opacity', 128, 2);
  await check('transparent frame', 0, 3);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadFile(path.resolve('index.html'));
  const source = buildSync({
    stdin: { resolveDir: process.cwd(), contents: `
      import { useHarmonyStore } from './src/store/useHarmonyStore';
      import { createLayerPainter } from './src/components/stage/createLayerPainter';
      import { projectData } from './src/store/projectData';
      import { paperColor } from './src/utils/canvasPaper';
      import { renderFrameToCanvas } from './src/utils/canvasRenderer';
      export const run = () => (${verify})(useHarmonyStore.getState, projectData, paperColor, renderFrameToCanvas, createLayerPainter);
    ` },
    bundle: true, write: false, globalName: 'paperTest', define: { 'process.env.NODE_ENV': '"production"' }
  }).outputFiles[0].text;
  await win.webContents.executeJavaScript(source + '\npaperTest.run()');
  console.log('PASS paper migration and PNG alpha');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
