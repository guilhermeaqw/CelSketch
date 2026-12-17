// electron scripts/navigatorSession.electron.test.cjs
const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const profile = process.env.CELSKETCH_TEST_PROFILE ||
  fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-navigator-'));
app.setPath('userData', profile);
app.setPath('sessionData', profile);
const cycles=Number(process.env.QA_CYCLES || 3);
if(!Number.isInteger(cycles)||cycles<1||cycles>500)throw Error('Invalid QA_CYCLES');
let peak = 0, samples = 0;
// Two scene changes and two comparison transitions per cycle, each with its own 4s wait.
setTimeout(() => {
  console.error('Navigator session timed out', { cycles, samples, rendererPeakKiB: peak });
  app.exit(2);
}, 60000 + cycles * 16000);

app.whenReady().then(async () => {
  // Exercise foreground frame scheduling without taking focus or showing test artwork.
  const foreground = process.env.QA_FOREGROUND === '1';
  const win = new BrowserWindow({ show: foreground, focusable: false, skipTaskbar: true,
    opacity: foreground ? 0 : 1, webPreferences: {
    partition: 'navigator-test', backgroundThrottling: false
  } });
  // A private origin supports the real store's localStorage without loading the app.
  win.webContents.session.protocol.handle('https', () => new Response(
    '<!doctype html><canvas data-drawing-canvas width="80" height="40"></canvas>' +
    '<main style="display:flex;width:272px;height:296px"></main>',
    { headers: { 'Content-Type': 'text/html' } }
  ));
  await win.loadURL('https://navigator.invalid/');
  const { outputFiles } = buildSync({
    stdin: { resolveDir: path.resolve(__dirname, '..'), contents: `
      import { createElement } from 'react';
      import { createRoot } from 'react-dom/client';
      import NavigatorPanel from './src/components/NavigatorPanel';
      import { useHarmonyStore as store } from './src/store/useHarmonyStore';
      import { renderFrameToCanvas } from './src/utils/frameRenderer';
      import { holdOriginal, releaseOriginal } from './src/components/canvas/postComparison';
      window.exercise = ${exercise.toString()};
    ` },
    bundle: true, write: false, outfile: 'navigator.js', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }
  });
  const code = ext => outputFiles.find(file => file.path.endsWith(ext)).text;
  await win.webContents.executeJavaScript(`
    document.head.appendChild(document.createElement('style')).textContent =
      ${JSON.stringify(code('.css'))};
    ${code('.js')}
    void 0;
  `);
  const pid = win.webContents.getOSProcessId();
  const memory = () => app.getAppMetrics().find(m => m.pid === pid)?.memory.workingSetSize;
  const start = memory();
  if (!Number.isFinite(start)) throw Error('Renderer working set unavailable');
  peak = start;
  const timer = setInterval(() => {
    const current = memory();
    if (Number.isFinite(current)) {
      samples++;
      peak = Math.max(peak, current);
    }
  }, 100);
  try {
    const result = await win.webContents.executeJavaScript(
      `window.exercise(${cycles}).catch(error => String(error.stack || error))`
    );
    if (typeof result === 'string') throw Error(result);
    const end = memory();
    await new Promise(resolve => setTimeout(resolve, 2000));
    const idle = memory();
    if (!samples || ![end,idle].every(Number.isFinite)) throw Error('Incomplete memory samples');
    const mib = kb => +(kb / 1024).toFixed(2);
    console.log('PASS Navigator', JSON.stringify({ cycles, foreground, ...result, samples,
      rendererWorkingSetMiB: { start: mib(start), peak: mib(Math.max(peak,end,idle)),
        unmounted: mib(end), idle2s: mib(idle), delta: mib(idle-start) }
    }));
  } finally {
    clearInterval(timer);
  }
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });

async function exercise(cycles) {
  const started = performance.now();
  const state = store.getState;
  const root = createRoot(document.querySelector('main'));
  const fill = (color, w, h) => ({
    tool: 'fill', color, size: 1, opacity: 1,
    points: [[0,0],[w,0],[w,h],[0,h]].map(([x,y]) => ({ x, y, pressure: 1 }))
  });
  const key = rotation => ({ rotation, x: 0, y: 0, scale: 1, opacity: 1 });
  state().createNewScene('Masked', 128, 128, 12, 2);
  const a = state().activeSceneId;
  // The default layer also supplies white paper. Use ordinary transparent artwork.
  const ink = { ...state().layers.find(layer => layer.id === state().activeLayerId), background: false };
  const half = fill('#ffffff', 64, 128);
  store.setState({ layers: [
    { ...ink, maskLayerId: 'mask', opacity: 0.5,
      frames: { 1: [fill('#ff0000',128,128)], 2: [fill('#0000ff',128,128)] } },
    { ...ink, id: 'mask', visible: false, frames: { 1: [half], 2: [half] },
      keyframes: { 1: key(0), 2: key(90) } }
  ] });
  state().setZoom(1);
  root.render(createElement(NavigatorPanel));

  const canvas = () => document.querySelector('.navigator-area canvas');
  const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
  async function wait(label, inspect) {
    const end = performance.now() + 4000;
    let reason;
    do {
      await tick();
      reason = inspect();
      if (!reason) return;
    } while (performance.now() < end);
    throw new Error(label + ': ' + reason);
  }
  const clear = [0,0,0,0], red = [255,0,0,128], blue = [0,0,255,128], green = [0,255,0,255];
  const first = [red,clear,red,clear], second = [blue,blue,clear,clear];
  const wide = [green,green,green,green];
  function inspect(scene, frame, expected) {
    const c = canvas();
    if (!c || c.getAttribute('aria-busy') !== 'false') return 'preview pending';
    const s = state();
    if (s.activeSceneId !== scene || s.currentFrame !== frame) return 'wrong scene/frame';
    if (Math.abs(c.width - c.height * s.canvasWidth / s.canvasHeight) > 1)
      return 'wrong aspect ' + c.width + 'x' + c.height;
    const ctx = c.getContext('2d');
    for (let i = 0; i < 4; i++) {
      const x = c.width * (i % 2 ? .75 : .25), y = c.height * (i < 2 ? .25 : .75);
      const actual = ctx.getImageData(x,y,1,1).data;
      if (actual.some((v,j) => Math.abs(v - expected[i][j]) > 2))
        return 'quadrant ' + i + ' got ' + actual + ' expected ' + expected[i];
    }
  }
  const preview = (label, ...args) => wait(label, () => inspect(...args));
  await preview('left mask', a, 1, first);
  state().setRotation(90);
  await wait('viewport rotation', () => {
    const points = document.querySelector('.navigator-area polygon').points;
    const scale = canvas().getBoundingClientRect().width / 128;
    // Inverse quarter turn of the 80 by 40 stage centered at (64,64).
    for (const [i,[x,y]] of [[44,104],[44,24],[84,24],[84,104]].entries()) {
      const p = points.getItem(i);
      if (Math.hypot(p.x / scale - x, p.y / scale - y) > .1)
        return 'unexpected viewport corner ' + i;
    }
    return inspect(a, 1, first);
  });
  state().setIsPlaying(true);
  state().nextFrame();
  await preview('rotated mask', a, 2, second);
  state().setCurrentFrame(1);
  await preview('rewind', a, 1, first);
  state().nextFrame();
  await preview('replay', a, 2, second);
  state().setIsPlaying(false);

  state().createNewScene('Wide', 192, 96, 12, 2);
  const b = state().activeSceneId;
  const layer = state().layers.find(item => item.id === state().activeLayerId);
  store.setState({ layers: [{ ...layer, frames: { 1: [fill('#00ff00',192,96)] } }] });
  await preview('wide scene', b, 1, wide);
  for (let i = 0; i < cycles; i++) {
    state().switchSceneTab(a);
    await preview('restore masked ' + i, a, 2, second);
    state().switchSceneTab(b);
    await preview('restore wide ' + i, b, 1, wide);
  }
  for (const id of [a,b,a,b,a]) {
    state().switchSceneTab(id);
    await tick();
  }
  await preview('rapid switches', a, 2, second);
  await new Promise(resolve => setTimeout(resolve, 350));
  const stale = inspect(a, 2, second);
  if (stale) throw new Error('late preview: ' + stale);
  if ([...document.querySelectorAll('.navigator-area polygon')].some(p => getComputedStyle(p).fill !== 'none'))
    throw Error('viewport tints the artwork');
  state().createNewScene('Colour', 768, 384, 12, 2);
  const base = {...ink, id:'paper', background:true, frames:{1:[fill('#f6ae62',768,384)]}};
  const top = {...ink, blendMode:'multiply', opacity:.8, frames:{1:[fill('#3377dd',380,270)]}};
  const post = {...state().postProcess, enabled:true, chromaticAberration:14, motionBlur:12, motionBlurAngle:0, vignette:35};
  function reference(layers, settings) {
    const full=document.createElement('canvas');
    renderFrameToCanvas(full,layers,1,768,384,'#ffffff',false,settings);
    let expected;
    return () => {
      const c=canvas();
      if (c.width!==2*c.height) return 'waiting for resize';
      if (c.getAttribute('aria-busy') !== 'false') return 'preview pending';
      const pixels=ctx=>ctx.getImageData(0,0,c.width,c.height).data;
      if (!expected || expected.length !== c.width*c.height*4) {
        const ref=Object.assign(document.createElement('canvas'),{width:c.width,height:c.height}).getContext('2d');
        ref.imageSmoothingQuality='high';
        ref.drawImage(full,0,0,c.width,c.height);
        expected=pixels(ref);
      }
      const a=expected, b=pixels(c.getContext('2d'));
      const i=a.findIndex((v,i)=>Math.abs(v-b[i])>2);
      if(i>=0)return 'channel '+i+' expected '+a[i]+' got '+b[i];
    };
  }
  const plain=[top,base];
  store.setState({layers:plain,postProcess:{...post,enabled:false}});
  await wait('blend without effects',reference(plain,null));
  const fx=[{...top,effects:{blur:3,glow:9,glowColor:'#dc2477',dropShadow:true}},base];
  store.setState({layers:fx,postProcess:post});
  await wait('effects before reduction',reference(fx,post));
  const masked = [
    { ...fx[0], maskLayerId: 'clip' },
    { ...ink, id: 'clip', visible: false, frames: { 1: [fill('#ffffff',220,180)] } },
    base
  ];
  const original = reference(masked,null), processed = reference(masked,post);
  store.setState({ layers: masked });
  await wait('masked effects',processed);
  const owner=Symbol();
  const delays = [];
  for (let i = 0; i < cycles; i++) {
    let t = performance.now();
    holdOriginal(owner);
    try {
      await wait('original ' + i,original);
      delays.push(performance.now()-t);
    } finally {
      t = performance.now();
      releaseOriginal(owner);
    }
    await wait('restored effects ' + i,processed);
    delays.push(performance.now()-t);
  }
  root.unmount();
  delays.sort((a,b) => a-b);
  return { durationMs: Math.round(performance.now()-started), comparisons: delays.length,
    comparisonP95Ms: Math.round(delays[Math.ceil(delays.length*.95)-1]),
    comparisonMaxMs: Math.round(delays.at(-1)) };
}
