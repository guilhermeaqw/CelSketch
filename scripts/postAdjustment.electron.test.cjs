const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE ||
  mkdtempSync(join(tmpdir(), 'cel-post-adjustment-')));

function sample({ renderFrameToCanvas, DEFAULT_POST_PROCESS }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const drawing = (id, left, right, color) => ({
    id, type: 'drawing', visible: true, opacity: 1, holdFrames: true,
    frames: { 1: [{
      tool: 'fill', opacity: 1, color,
      points: [[left,0],[right,0],[right,64],[left,64]].map(([x,y]) => ({x,y}))
    }] }
  });
  const base = drawing('base', 0, 48, '#ffffff');
  const top = drawing('top', 56, 64, '#ff8000');
  const postProcess = { ...DEFAULT_POST_PROCESS, enabled: true, vignette: 100 };
  const key = opacity => ({ x: 0, y: 0, rotation: 0, scale: 1, opacity });
  const adjustment = {
    id: 'post', type: 'drawing', adjustment: true, visible: true, frames: {},
    opacity: 1, postProcess, keyframes: { 1: key(0), 3: key(1) }
  };
  function render(layers, frame, globalPost, paper = null) {
    renderFrameToCanvas(canvas, layers, frame, 64, 64, paper, false, globalPost);
    return [2, 51, 61].map(x => Array.from(ctx.getImageData(x, 2, 1, 1).data));
  }
  const mask = { ...drawing('mask', 0, 24, '#ffffff'), visible: false };
  const masked = render([{ ...adjustment, maskLayerId: mask.id }, base, mask], 3);
  const outsideMask = Array.from(ctx.getImageData(42, 2, 1, 1).data);
  return {
    masked, outsideMask,
    globalPaper: render([base], 3, postProcess, '#ffffff'),
    layerPaper: render([adjustment, base], 3, null, '#ffffff'),
    translucent: [1, 2, 3].map(frame => render([adjustment, { ...base, opacity: 0.5 }], frame)[0]),
    animated: [1, 2, 3].map(frame => render([top, adjustment, base], frame)),
    reference: render([base], 3, postProcess)[0],
    hidden: render([top, { ...adjustment, visible: false }, base], 3),
    clipped: render([top, { ...adjustment, clippingMask: true }, base], 3)
  };
}

app.whenReady().then(async () => {
  const src = buildSync({
    stdin: {
      contents: `export { renderFrameToCanvas } from './src/utils/frameRenderer';
                 export { DEFAULT_POST_PROCESS } from './src/utils/postProcessUtils';`,
      resolveDir: process.cwd()
    },
    bundle: true, write: false, format: 'iife', globalName: 'renderer'
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const result = await win.webContents.executeJavaScript(src + ';(' + sample + ')(renderer)');
  const { animated, reference, hidden, clipped } = result;
  assert.deepEqual(result.layerPaper, result.globalPaper);
  assert.ok(reference[0] < 200, 'Vignette should visibly darken the corner');
  assert.deepEqual(animated[0][0], [255, 255, 255, 255]);
  assert.deepEqual(animated[2][0], reference);
  for (const [i, value] of animated[1][0].entries()) {
    assert.ok(Math.abs(value - (255 + reference[i]) / 2) <= 1, 'Interpolated channel ' + i);
  }
  for (const [base, gap, top] of animated) {
    assert.equal(base[3], 255);
    assert.deepEqual(gap, [0, 0, 0, 0]);
    assert.deepEqual(top, [255, 128, 0, 255]);
  }
  assert.deepEqual(hidden, animated[0]);
  assert.deepEqual(clipped, animated[2]);
  assert.deepEqual(result.masked[0], reference);
  assert.deepEqual(result.outsideMask, [255, 255, 255, 255]);
  for (const [i, pixel] of result.translucent.entries()) {
    assert.ok(Math.abs(pixel[3] - 128) <= 1, 'Translucent alpha at frame ' + (i + 1));
    assert.ok(Math.abs(pixel[0] - animated[i][0][0]) <= 3, 'Translucent red at frame ' + (i + 1));
  }
  console.log('Post adjustment RGBA at 0/50/100%', animated.map(row => row[0]));
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
