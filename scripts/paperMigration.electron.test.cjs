const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

async function verify(get, projectData, paperColor, renderFrameToCanvas) {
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
      import { projectData } from './src/store/projectData';
      import { paperColor } from './src/utils/canvasPaper';
      import { renderFrameToCanvas } from './src/utils/canvasRenderer';
      export const run = () => (${verify})(useHarmonyStore.getState, projectData, paperColor, renderFrameToCanvas);
    ` },
    bundle: true, write: false, globalName: 'paperTest', define: { 'process.env.NODE_ENV': '"production"' }
  }).outputFiles[0].text;
  await win.webContents.executeJavaScript(source + '\npaperTest.run()');
  console.log('PASS paper migration and PNG alpha');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
