const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

// Pixel proof for the append-only stamp painter: feeding points frame by
// frame must produce the exact committed renderStroke pixels. The only
// allowed difference is the trailing endpoint dab, which the live painter
// holds back and the pen-up replay adds.
async function check({ paintStampAppend, renderStroke, getCachedImage }) {
  const surface = (read = false) =>
    Object.assign(document.createElement('canvas'), { width: 1024, height: 512 })
      .getContext('2d', { willReadFrequently: read });

  // Asymmetric translucent stamp tip so rotation/aspect/alpha all matter.
  const tip = Object.assign(document.createElement('canvas'), { width: 48, height: 36 });
  const tctx = tip.getContext('2d');
  const grad = tctx.createLinearGradient(0, 0, 48, 36);
  grad.addColorStop(0, 'rgba(240,40,20,0.9)');
  grad.addColorStop(1, 'rgba(20,60,240,0.35)');
  tctx.fillStyle = grad;
  tctx.beginPath();
  tctx.ellipse(20, 16, 19, 13, 0.5, 0, Math.PI * 2);
  tctx.fill();
  const frame = tip.toDataURL();
  await getCachedImage(frame).decode();

  const base = surface();
  base.fillStyle = '#d8cfb8';
  base.fillRect(0, 0, 1024, 512);
  base.fillStyle = '#7a6a4a';
  for (let x = 0; x < 1024; x += 64) base.fillRect(x, 0, 20, 512);

  const modulation = {
    x: [{ kind: 'noise', scale: 24, amount: 0.6, seed: 3 }],
    rotation: [{ kind: 'time', wave: 'sine', frequency: 2, amount: 0.8 }],
    aspect: [{ kind: 'curve', curve: [0.2, 0.9] }]
  };
  const makeStroke = (tool, endX) => ({
    id: 'stamp-' + tool + '-' + endX, tool, preset: 'sai_pen', color: '#123456',
    size: 40, minSizeRatio: 0.25, opacity: 0.8, smoothing: 35,
    pressureMapping: {
      size: [0.1, 1], opacity: [0.2, 1], seed: 7,
      stamp: {
        frames: [frame], durations: [1000], speed: 1, spacing: 50,
        modulation, weightCode: [{ kind: 'curve', curve: [0.3, 1] }]
      }
    },
    points: []
  });
  const fillPoints = (stroke, endX) => {
    for (let x = 60, i = 0; x <= endX; x += 8, i++) {
      stroke.points.push({
        x, y: 256 + 60 * Math.sin(i * 0.11),
        pressure: 0.3 + 0.7 * Math.abs(Math.sin(i * 0.07)), elapsedMs: i * 11
      });
    }
  };
  const pixels = ctx => ctx.getImageData(0, 0, 1024, 512).data;

  // Exact case: straight run whose length is a whole number of spacings
  // (800px at 20px spacing), so the committed render has no endpoint dab.
  for (const tool of ['brush', 'eraser']) {
    const live = makeStroke(tool, 860);
    const actual = surface(true);
    for (let x = 60, i = 0; x <= 860; x += 8, i++) {
      live.points.push({
        x, y: 256, pressure: 0.3 + 0.7 * Math.abs(Math.sin(i * 0.07)), elapsedMs: i * 11
      });
      if (!paintStampAppend(actual, live, () => base.canvas, 'base:1'))
        throw Error(tool + ' append refused at point ' + i);
    }
    const expected = surface(true);
    expected.drawImage(base.canvas, 0, 0);
    renderStroke(expected, live, undefined, 1, false);
    const a = pixels(actual), b = pixels(expected);
    if (!b.some((v, j) => j % 4 === 3 && v > 0)) throw Error(tool + ' missing ink');
    for (let j = 0; j < a.length; j++)
      if (a[j] !== b[j])
        throw Error(tool + ' pixel mismatch at ' + ((j >> 2) % 1024) + ',' +
          Math.floor(j / 4096) + ' channel ' + (j % 4) + ': ' + a[j] + ' vs ' + b[j]);
  }

  // Endpoint case: a curved stroke ending between dabs. Every differing
  // pixel must sit inside the held-back endpoint dab's footprint.
  const live = makeStroke('brush', 873);
  const actual = surface(true);
  const all = [];
  fillPoints(live, 868);
  all.push(...live.points);
  live.points = [];
  for (const point of all) {
    live.points.push(point);
    if (!paintStampAppend(actual, live, () => base.canvas, 'base:1'))
      throw Error('curved append refused');
  }
  const expected = surface(true);
  expected.drawImage(base.canvas, 0, 0);
  renderStroke(expected, live, undefined, 1, false);
  const a = pixels(actual), b = pixels(expected);
  const last = all[all.length - 1];
  let diffs = 0;
  for (let j = 0; j < a.length; j += 4) {
    if (a[j] === b[j] && a[j + 1] === b[j + 1] && a[j + 2] === b[j + 2] && a[j + 3] === b[j + 3])
      continue;
    diffs++;
    const x = (j >> 2) % 1024, y = Math.floor(j / 4096);
    if (Math.hypot(x - last.x, y - last.y) > 80)
      throw Error('diff outside endpoint dab at ' + x + ',' + y);
  }
  if (!diffs) throw Error('endpoint dab should differ before pen-up replay');
  return diffs;
}

app.whenReady().then(async () => {
  const source = buildSync({
    stdin: {
      contents: [
        "export { paintStampAppend } from './src/utils/stampAppend';",
        "export { renderStroke } from './src/utils/strokePainter';",
        "export { getCachedImage } from './src/utils/layerResolver';"
      ].join('\n'),
      resolveDir: process.cwd()
    },
    bundle: true, write: false, platform: 'browser', format: 'iife',
    globalName: 'paint', define: { 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  await win.webContents.executeJavaScript(source);
  const result = await win.webContents.executeJavaScript(
    '(' + check + ')(paint).then(v => ({ ok: v }), e => ({ error: String(e && e.stack || e) }))');
  if (!result || result.error) throw Error(result ? result.error : 'no result');
  console.log('Stamp append pixels verified, endpoint diff pixels', result.ok);
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
