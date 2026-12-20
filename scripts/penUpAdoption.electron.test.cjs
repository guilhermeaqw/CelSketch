const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const { packageBStage } = require('./penUpAdoptionCases.cjs');
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

// Pen-up must adopt the already-painted live buffer instead of replaying the
// whole long stroke. Pixel stages compare incremental live painting (plus the
// finalize delta) against a committed renderStroke; timing stages measure the
// old cachedLayer append replay against the adoption path. Run with
// CELSKETCH_BENCH=1 to print timings without asserting on them.
function stage(api, name) {
  const W = 960, H = 540;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const flush = ctx => ctx.getImageData(0, 0, 1, 1).data[0];
  const points = n => Array.from({ length: n }, (_, i) => ({
    x: 480 + 420 * Math.sin(i * 0.0021), y: 270 + 220 * Math.sin(i * 0.0037 + 1),
    pressure: 0.55 + 0.4 * Math.sin(i * 0.001), elapsedMs: i * 4
  }));
  const stroke = (n, preset, opacity = 1, extra = {}) => ({
    id: 'long', tool: 'brush', preset, color: '#141414', size: 13, opacity,
    smoothing: 35, smoothEdges: true, minSizeRatio: 0.05, points: points(n), ...extra
  });
  const diff = (a, b) => {
    const da = a.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const db = b.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    let n = 0, max = 0;
    for (let i = 0; i < da.length; i++) {
      const d = Math.abs(da[i] - db[i]);
      if (d) { n++; if (d > max) max = d; }
    }
    return { n, max, total: da.length };
  };
  const time = fn => { const t = performance.now(); const r = fn(); return { ms: performance.now() - t, r }; };

  if (name.startsWith('pixels:')) {
    const [, preset, op] = name.split(':');
    const full = stroke(20000, preset, Number(op));
    const committed = mk();
    api.renderStroke(committed.getContext('2d'), full);
    flush(committed.getContext('2d'));
    const live = mk(), lctx = live.getContext('2d');
    if (api.canRenderLiveIncremental(full)) {
      const scratch = api.liveIncrementalUsesScratch(full);
      const state = api.createLiveDabState();
      const target = scratch ? mk() : live, tctx = target.getContext('2d');
      const draft = { ...full, points: [] };
      for (let end = 2000; end <= 20000; end += 2000) {
        draft.points.push(...full.points.slice(end - 2000, end));
        api.renderLiveStrokeIncremental(tctx, draft, state, scratch);
      }
      api.renderIncrementalDabsWithState(tctx, full, state, full.color,
        scratch ? 1 : full.opacity, scratch, true);
      if (scratch) { lctx.globalAlpha = full.opacity; lctx.drawImage(target, 0, 0); }
    } else {
      const draft = { ...full, points: [] };
      for (let end = 2000; end <= 20000; end += 2000) {
        draft.points.push(...full.points.slice(end - 2000, end));
        if (!api.paintRibbonAppend(lctx, draft, () => null, 'a:1:base:0:0'))
          throw Error('ribbon append refused');
      }
    }
    flush(lctx);
    return diff(live, committed);
  }

  if (name.startsWith('append:') || name.startsWith('adopt:')) {
    const n = Number(name.split(':')[1]);
    const base = Array.from({ length: 20 }, (_, i) => ({ ...stroke(100, 'sai_pen'), id: 'b' + i }));
    const long = stroke(n, 'sai_pen');
    const cache = new Map();
    api.cachedLayer(cache, 'a:1:base', base, W, H, 0, 32, true,
      (t, s) => api.renderStroke(t, s));
    let swapped = null;
    if (name.startsWith('adopt:')) {
      // Live buffer already holds base + long stroke, as after incremental paint.
      const liveBuffer = mk(), lctx = liveBuffer.getContext('2d');
      lctx.drawImage(cache.get('a:1:base').canvas, 0, 0);
      const draft = { ...long, points: [] };
      for (let end = 5000; end <= n; end += 5000) {
        draft.points.push(...long.points.slice(end - 5000, end));
        if (!api.paintRibbonAppend(lctx, draft,
          () => cache.get('a:1:base').canvas, 'a:1:base:' + base.length + ':0'))
          throw Error('ribbon append refused');
      }
      flush(lctx);
      api.offerLiveAdoption(cache, {
        key: 'a:1:base', strokeId: long.id, baseCount: base.length,
        baseLastPoints: base[base.length - 1].points, canvas: liveBuffer,
        width: W, height: H, imgTick: 0, ready: true,
        swap: replacement => { swapped = replacement; }
      });
    }
    const { ms, r: bmp } = time(() => {
      const c = api.cachedLayer(cache, 'a:1:base', [...base, long], W, H, 0, 32, true,
        (t, s) => api.renderStroke(t, s));
      flush(c.getContext('2d'));
      return c;
    });
    if (n > 20000) return { ms, swapped: !!swapped, n: 0, max: 0, total: W * H * 4 };
    const expected = mk(), ectx = expected.getContext('2d');
    for (const s of [...base, long]) api.renderStroke(ectx, s);
    flush(ectx);
    return { ms, swapped: !!swapped, ...diff(bmp, expected) };
  }
  const pkg = packageBStage(api, name, { W, H, mk, flush, points, stroke, diff });
  if (pkg) return pkg;

  if (name === 'layers300') {
    const layerBmp = mk(), bctx = layerBmp.getContext('2d');
    bctx.fillStyle = 'rgba(20,20,20,0.05)'; bctx.fillRect(0, 0, W, H);
    const layers = Array.from({ length: 300 }, (_, i) => ({
      id: 'L' + i, type: 'drawing', visible: true, opacity: 1, frames: { 1: [] }
    }));
    const comp = new api.LiveComposition();
    const target = mk(), tctx = target.getContext('2d');
    let painted = 0;
    const paint = (ctx, start, end) => {
      for (let i = start; i < end; i++) { painted++; ctx.drawImage(layerBmp, 0, 0); }
    };
    const deps = [W, H, W, H, 1, 0, false];
    const paper = { width: W, height: H, share: { layers, frame: 1, ready: () => true } };
    comp.draw(tctx, layers, 'L150', true, false, deps, paint, false, paper);
    flush(tctx);
    // Pen-up: only the active layer object changes.
    const next = layers.slice();
    next[150] = { ...layers[150] };
    painted = 0;
    const { ms } = time(() => {
      comp.draw(tctx, next, 'L150', true, false, deps, paint, false,
        { width: W, height: H, share: { layers: next, frame: 1, ready: () => true } });
      flush(tctx);
    });
    return { ms, painted, n: 0, max: 0, total: W * H * 4 };
  }
  throw Error('unknown stage ' + name);
}

app.whenReady().then(async () => {
  const source = buildSync({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
export { renderStroke, canRenderLiveIncremental, liveIncrementalUsesScratch,
  renderLiveStrokeIncremental, createLiveDabState } from './src/utils/canvasRenderer.ts';
export { renderIncrementalDabsWithState } from './src/utils/liveBrush.ts';
export { cachedLayer, offerLiveAdoption } from './src/utils/layerHistoryCache.ts';
export { paintRibbonAppend } from './src/utils/ribbonAppend.ts';
export { liveDabPoints } from './src/utils/liveHoldback.ts';
export { paintSymmetricDabs, symmetryFootprintsDisjoint } from './src/utils/liveSymmetry.ts';
export { symmetryCopies } from './src/utils/symmetry.ts';
export { adoptionOffer } from './src/utils/adoptionTarget.ts';
export { materializeHeld, appendCel } from './src/store/heldCel.ts';
export { pointsBounds } from './src/tiles/eligibility.ts';
export { restoreDraftRect, tileRect } from './src/tiles/draftRestore.ts';
export { LiveComposition } from './src/components/canvas/liveComposition.ts';`
    },
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'api',
    define: { 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  await win.webContents.executeJavaScript(source);
  await win.webContents.executeJavaScript(`void (window.packageBStage = ${packageBStage})`);
  const bench = !!process.env.CELSKETCH_BENCH;
  const stages = [
    'pixels:sai_pen:1', 'pixels:sai_pen:0.5', 'pixels:csp_line:0.6',
    'pixels:sai_airbrush:1', 'pixels:sai_binary:0.7',
    'hook:sai_airbrush:0.8', 'hook:csp_line:0.6', 'hook:sai_binary:0.6',
    'hook:sai_pencil:1', 'eraser:sai_airbrush:0.8', 'eraser:csp_line:0.6',
    'eraser:sai_binary:0.6', 'symmetry:vertical:sai_airbrush:0.7:brush',
    'symmetry:cross:sai_airbrush:0.7:brush',
    'symmetry:vertical:sai_airbrush:0.7:eraser', 'held',
    'append:20000', 'adopt:20000', 'layers300',
    ...(bench ? ['append:100000', 'adopt:100000'] : [])
  ];
  for (const name of stages) {
    const result = await win.webContents.executeJavaScript(
      `try { (${stage})(api, ${JSON.stringify(name)}) } catch (e) { String(e && e.stack || e) }`);
    console.log(name, JSON.stringify(result));
    if (typeof result !== 'object' || !result) throw Error(name + ' failed: ' + result);
    if (result.max > 16) throw Error(name + ' pixel delta too large: ' + JSON.stringify(result));
    // Package B cases must be pixel-exact: adoption seals these buffers.
    // Scratch presets (csp_line) already composite with a <=4/255 GPU
    // filtering delta in the pre-existing pixels stage, so they keep that
    // bound instead of exact zero.
    if (/^(hook|eraser|symmetry|held)/.test(name) &&
        (/csp_line|sai_binary/.test(name) ? result.max > 4 : result.n !== 0))
      throw Error(name + ' not pixel-exact: ' + JSON.stringify(result));
    if (name === 'held' && result.adopted !== 1)
      throw Error('held cel did not adopt under target key: ' + JSON.stringify(result));
    if (name.startsWith('adopt:') && !result.swapped) throw Error(name + ' did not adopt');
    if (!bench && name.startsWith('adopt:') && result.ms > 50)
      throw Error(name + ' adoption too slow: ' + result.ms + 'ms');
  }
  console.log('Pen-up adoption verified');
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
