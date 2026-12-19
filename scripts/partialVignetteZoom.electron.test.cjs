const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
app.disableHardwareAcceleration();
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

function compare({ StageTiles, finishDraftRegion, beginAdjustmentStack, applyAdjustment, DEFAULT_POST_PROCESS }) {
  const width = 1536, height = 1024;
  const post = {
    id: 'post', type: 'drawing', visible: true, opacity: 1, adjustment: true, frames: {},
    postProcess: { ...DEFAULT_POST_PROCESS, enabled: true, vignette: 90 }
  };
  const layers = [post, { id: 'ink', type: 'drawing', visible: true, opacity: 1, frames: { 1: [] } }];
  const input = {
    scene: { layers, activeLayerId: 'ink', currentFrame: 1, symmetryMode: 'none',
      canvasWidth: width, canvasHeight: height, graphics: { scale: 1 } },
    surfaces: {}, selection: {}, studyView: {}, gesture: { liquifySessionRef: {} },
    transformState: {}, bucket: {}
  };

  for (const zoom of [.25, .41]) {
    const w = Math.ceil(width * zoom) + 32, h = Math.ceil(height * zoom) + 32;
    const view = new DOMMatrix([zoom, 0, 0, zoom, 12.5, 9.25]);
    const screen = () => Object.assign(document.createElement('canvas'), {
      width: w, height: h
    }).getContext('2d', { willReadFrequently: true });
    const actual = screen(), expected = screen(), tiles = new StageTiles();
    const owner = { current: null };
    const stroke = { tool: 'brush', preset: 'sai_pen', size: 36, points: [] };

    function paint(target, cache, region) {
      const ctx = beginAdjustmentStack(target, layers, width, height, cache, !!region);
      ctx.save();
      if (region) {
        if (ctx.isPointInPath(region, width - 1, height - 1)) throw Error('Full document clip');
        ctx.clip(region);
        ctx.clearRect(0, 0, width, height);
      }
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#1754bc';
      for (const { x, y } of stroke.points) ctx.fillRect(x - 16, y - 16, 32, 32);
      applyAdjustment(ctx, post, layers, 1, () => {});
      ctx.restore();
      target.clearRect(0, 0, w, h);
      target.setTransform(view);
      target.drawImage(ctx.canvas, 0, 0);
      target.resetTransform();
      return ctx;
    }

    paint(actual, owner);
    for (const x of [54, 127, 263, 398, 76]) {
      if (x === 76) stroke.points.length = 1;
      stroke.points.push({ x, y: 90, pressure: 1 });
      actual.save();
      const finish = tiles.begin(actual, stroke, null, String(zoom), view);
      // Truncating an append-only stroke can invalidate the screen tiles.
      if (x !== 76 && (!finish || !tiles.dirty?.documentClip(view))) throw Error('Missing screen tiles at ' + zoom);
      const region = finishDraftRegion(owner.current, input, stroke, true, true, x === 54);
      if (!region) throw Error('Missing document region at ' + zoom + ', x=' + x);
      const partial = paint(actual, owner, region);
      actual.restore();
      finish?.(view);
      const full = paint(expected);
      if (full.getImageData(5, 5, 1, 1).data[0] >= 190) throw Error('Inactive vignette');
      if (full.getImageData(x, 90, 1, 1).data[0] > 40) throw Error('Missing mark');

      // Also check retained pixels outside the screen clip for cumulative darkening.
      for (const [space, a, b] of [['document', partial, full], ['screen', actual, expected]]) {
        const { width, height } = a.canvas;
        const pixels = c => c.getImageData(0, 0, width, height).data;
        const left = pixels(a), right = pixels(b);
        for (let i = 0; i < left.length; i++) {
          if (Math.abs(left[i] - right[i]) <= 1) continue;
          throw Error(JSON.stringify({ space, zoom, tip: x, x: (i >> 2) % width,
            y: Math.floor(i / (4 * width)), channel: 'RGBA'[i % 4], actual: left[i], expected: right[i] }));
        }
      }
    }
  }
}

app.whenReady().then(async () => {
  const source = buildSync({
    stdin: { resolveDir: process.cwd(), contents: `
      export { StageTiles } from './src/tiles/stageTiles';
      export { finishDraftRegion } from './src/components/stage/stagePostUpdate';
      export { beginAdjustmentStack, applyAdjustment } from './src/utils/adjustmentStack';
      export { DEFAULT_POST_PROCESS } from './src/utils/postProcessUtils';
    ` },
    bundle: true, write: false, format: 'iife', globalName: 'paint',
    define: { 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  await win.webContents.executeJavaScript(source + ';(' + compare + ')(paint)');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
