const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const { mkdtempSync } = require('node:fs');
const path = require('node:path');

app.setPath('userData', mkdtempSync(path.join(app.getPath('temp'), 'warmup-sheets-')));

function verify({ store }) {
  const get = store.getState;
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const layer = name => get().layers.find(l => l.id === 'layer-warmup-' + name);
  const drawing = frame => layer(frame === 1 ? 'draw' : 'draw-' + frame);
  get().createWarmupScene();
  check(get().currentFrame === 1 && get().totalFrames === 5, 'Expected five warmup sheets');
  check(layer('guide')?.locked, 'Expected locked guide');

  const guides = {};
  const sheets = [1, 2, 3, 4, 5];
  for (const frame of sheets) {
    const draw = drawing(frame);
    check(draw?.type === 'drawing' && draw.visible && !draw.locked && !draw.holdFrames,
      'Invalid drawing layer for sheet ' + frame);
    const image = layer('guide').frames[frame][0];
    check(image.tool === 'image' && image.imageDataUrl, 'Missing guide ' + frame);
    guides[frame] = image.imageDataUrl;
  }
  check(new Set(Object.values(guides)).size === sheets.length, 'Sheets share a guide');

  function assertSheet(frame, expectedId) {
    check(get().currentFrame === frame, 'Expected sheet ' + frame);
    const draw = drawing(frame);
    const { activeLayerId, selectedLayerIds } = get();
    check(activeLayerId === draw.id && selectedLayerIds.length === 1 && selectedLayerIds[0] === draw.id,
      'Wrong drawing layer selected on sheet ' + frame);
    check(Object.keys(draw.frames).length === 1 && Array.isArray(draw.frames[frame]),
      'Expected isolated drawing on sheet ' + frame);
    const guide = layer('guide').frames[frame];
    check(guide.length === 1 && guide[0].imageDataUrl === guides[frame], 'Changed guide ' + frame);
    const strokes = draw.frames[frame];
    check(expectedId ? strokes.length === 1 && strokes[0].id === expectedId : strokes.length === 0,
      'Unexpected strokes on sheet ' + frame);
  }

  assertSheet(1);
  get().prevFrame();
  assertSheet(1);
  for (const frame of sheets) {
    get().setCurrentFrame(frame);
    assertSheet(frame);
    const id = 'stroke-' + frame;
    get().addStroke({
      id, tool: 'brush', artLayer: 'LA', color: '#000000', size: 4, opacity: 1,
      points: [{ x: 10, y: frame * 10 }, { x: 50, y: frame * 10 }]
    });
    assertSheet(frame, id);
  }
  get().setCurrentFrame(6);
  assertSheet(5, 'stroke-5');
  check(get().totalFrames === 5 && !drawing(6) && get().layers.every(l => !l.frames[6]),
    'Unexpected sixth sheet');
  get().toggleSelectLayer(drawing(4).id, true);
  check(get().currentFrame === 4, 'Ctrl selection did not follow sheet');
  get().toggleSelectLayer(drawing(5).id, false, true);
  check(get().currentFrame === 5, 'Range selection did not follow sheet');
  get().deleteSelectedLayers();
  check(drawing(4) && drawing(5), 'Deleted exercise sheets');
  get().setActiveLayer(drawing(4).id);
  assertSheet(4, 'stroke-4');
  get().toggleSelectLayer(drawing(5).id, false);
  assertSheet(5, 'stroke-5');
  for (const frame of sheets) {
    get().setCurrentFrame(frame);
    assertSheet(frame, 'stroke-' + frame);
  }
  return 'PASS warmup sheet navigation, bounds, guides and strokes';
}

app.whenReady().then(async () => {
  const source = buildSync({
    stdin: {
      resolveDir: path.resolve(__dirname, '..'),
      contents: "export { useHarmonyStore as store } from './src/store/useHarmonyStore';"
    },
    bundle: true, write: false, format: 'iife', globalName: 'testApi',
    loader: { '.css': 'empty' },
    define: { 'import.meta.url': 'location.href', 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(path.join(__dirname, '../package.json'));
  console.log(await win.webContents.executeJavaScript(source + '\n(' + verify + ')(testApi)'));
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
