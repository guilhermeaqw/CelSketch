const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

// Pen-up local clip vetoes: a disabled/invisible adjustment must not veto,
// and the dirty region must reach mask/clip/blend scratch work on pen-up
// (no draft stroke) so those passes run sub-rect instead of full-canvas.
// Pixel proof: regional repaint over the previous frame must equal a
// full repaint exactly, with zero full-canvas scratch ops.
function compare({ createBandPainter, stageFeatures, hasActiveAdjustment, canClipPost, beginAdjustmentStack }) {
  const layer = (o) => ({
    id: 'x', type: 'drawing', visible: true, opacity: 1, frames: {}, ...o
  });
  const disabled = [layer({ adjustment: true, postProcess: { enabled: false, vignette: 60 } })];
  const invisible = [layer({ adjustment: true, visible: false, postProcess: { enabled: true, vignette: 60 } })];
  const active = [layer({ adjustment: true, postProcess: { enabled: true, vignette: 60 } })];
  const tonal = [layer({ adjustment: true, effects: { curveMid: 170 } })];
  const zeroed = [layer({ adjustment: true, postProcess: { enabled: true, vignette: 0, bloomIntensity: 0 } })];
  const predicates = {
    // Visible disabled adjustment still isolates the stack from paper.
    disabledStack: stageFeatures(disabled).adjustments,
    disabledVeto: hasActiveAdjustment(disabled),
    disabledClip: canClipPost(disabled),
    invisibleStack: stageFeatures(invisible).adjustments,
    invisibleVeto: hasActiveAdjustment(invisible),
    invisibleClip: canClipPost(invisible),
    activeVeto: hasActiveAdjustment(active),
    tonalVeto: hasActiveAdjustment(tonal),
    zeroedVeto: hasActiveAdjustment(zeroed),
    noneVeto: hasActiveAdjustment([layer({})]),
    noneClip: canClipPost([layer({})])
  };

  const W = 480, H = 320;
  const region = { x: 150, y: 90, width: 180, height: 140 };
  let phase = 0;
  const surface = () => Object.assign(document.createElement('canvas'), { width: W, height: H });
  const shapes = {
    masksrc: [['rgba(255,255,255,0.85)', 60, 40, 300, 220]],
    base: [['rgba(70,110,200,0.55)', 0, 0, W, H], ['rgba(20,40,90,0.7)', 100, 60, 260, 180]],
    masked: [['rgba(230,60,50,0.65)', 40, 30, 380, 240]],
    clipBase: [['rgba(240,200,60,0.8)', 120, 70, 240, 170]],
    clipBlend: [['rgba(30,160,90,0.75)', 90, 50, 320, 200]],
    clipTop: [['rgba(120,40,180,0.5)', 180, 20, 200, 260]],
    blend: [['rgba(200,120,40,0.6)', 0, 120, W, 120]]
  };
  const drawRawLayer = (ctx, target, op, asMask) => {
    ctx.save();
    ctx.globalCompositeOperation = op;
    for (const [fill, x, y, w, h] of shapes[target.id] ?? []) {
      ctx.fillStyle = asMask ? 'rgba(255,255,255,0.8)' : fill;
      ctx.fillRect(x, y, w, h);
    }
    // Committed ink that only exists after pen-up, inside the region.
    if (phase === 1 && ['base', 'masked', 'clipBase'].includes(target.id)) {
      ctx.fillStyle = asMask ? 'rgba(255,255,255,0.9)' : 'rgba(10,10,10,0.85)';
      ctx.beginPath();
      ctx.arc(240, 160, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(170, 105, 130, 18);
    }
    ctx.restore();
    return true;
  };
  const ordered = [
    layer({ id: 'masksrc' }),
    layer({ id: 'base' }),
    layer({ id: 'masked', maskLayerId: 'masksrc' }),
    layer({ id: 'clipBase' }),
    layer({ id: 'clipBlend', clippingMask: true, blendMode: 'multiply' }),
    layer({ id: 'clipTop', clippingMask: true }),
    layer({ id: 'blend', blendMode: 'overlay' }),
    layer({ id: 'adjust', adjustment: true, postProcess: { enabled: false, vignette: 60 } })
  ];
  const painter = () => createBandPainter(
    {
      scene: {
        layers: ordered, transparentPaper: false, currentFrame: 0,
        onionSkin: false, isPlaying: false, onionPrev: 0, onionNext: 0
      },
      surfaces: { clipGroupCanvasRef: { current: null }, clipBlendScratchRef: { current: null } },
      deferPost: false
    },
    {
      ordered, canvasWidth: W, canvasHeight: H, drawRawLayer, soloActive: false,
      snapshot: undefined, getCachedLayerBitmap: () => surface(), viewport: null,
      worldWidth: W, worldHeight: H
    }
  );
  const pixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, W, H).data;
  const maxDiff = (a, b) => {
    const pa = pixels(a), pb = pixels(b);
    let max = 0, diffs = 0;
    for (let i = 0; i < pa.length; i++) {
      if (pa[i] !== pb[i]) { diffs++; max = Math.max(max, Math.abs(pa[i] - pb[i])); }
    }
    return { max, diffs };
  };
  const paper = (ctx) => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); };

  // Previous frame (draft shown), then pen-up: full reference vs regional.
  phase = 0;
  const previous = surface();
  paper(previous.getContext('2d'));
  painter()(previous.getContext('2d'), 0, ordered.length);

  phase = 1;
  const expected = surface();
  paper(expected.getContext('2d'));
  let fullOps = 0;
  const proto = CanvasRenderingContext2D.prototype;
  const origClear = proto.clearRect, origDraw = proto.drawImage;
  const countFull = (fn) => function (...args) {
    if (fn === origClear && args[2] >= W && args[3] >= H) fullOps++;
    if (fn === origDraw) {
      const dw = args.length === 3 ? args[0].width : args.length === 5 ? args[3] : args[7];
      const dh = args.length === 3 ? args[0].height : args.length === 5 ? args[4] : args[8];
      if (dw >= W && dh >= H) fullOps++;
    }
    return fn.apply(this, args);
  };
  proto.clearRect = countFull(origClear);
  proto.drawImage = countFull(origDraw);
  painter()(expected.getContext('2d'), 0, ordered.length);
  const fullPaintOps = fullOps;

  const actual = surface();
  const actx = actual.getContext('2d');
  actx.drawImage(previous, 0, 0);
  fullOps = 0;
  actx.save();
  actx.beginPath();
  actx.rect(region.x, region.y, region.width, region.height);
  actx.clip();
  actx.fillStyle = '#ffffff';
  actx.fillRect(region.x, region.y, region.width, region.height);
  painter()(actx, 0, ordered.length, region);
  actx.restore();
  const regionalOps = fullOps;
  proto.clearRect = origClear;
  proto.drawImage = origDraw;
  const roi = maxDiff(actual, expected);

  // Isolated stack with a disabled adjustment: regional stack repaint on
  // pen-up (clip + deferClear, as paintStageScene does with the footprint
  // region) must match the full stack paint, blend isolation included.
  const stackLayers = [
    layer({ id: 'base' }),
    layer({ id: 'blend', blendMode: 'overlay' }),
    layer({ id: 'adjust', adjustment: true, postProcess: { enabled: false, vignette: 60 } })
  ];
  const stackPainter = () => createBandPainter(
    {
      scene: {
        layers: stackLayers, transparentPaper: false, currentFrame: 0,
        onionSkin: false, isPlaying: false, onionPrev: 0, onionNext: 0
      },
      surfaces: { clipGroupCanvasRef: { current: null }, clipBlendScratchRef: { current: null } },
      deferPost: false
    },
    {
      ordered: stackLayers, canvasWidth: W, canvasHeight: H, drawRawLayer, soloActive: false,
      snapshot: undefined, getCachedLayerBitmap: () => surface(), viewport: null,
      worldWidth: W, worldHeight: H
    }
  );
  const paintStackFull = () => {
    const dest = surface();
    const dctx = dest.getContext('2d');
    paper(dctx);
    const owner = { current: null };
    const stack = beginAdjustmentStack(dctx, stackLayers, W, H, owner, false);
    stackPainter()(stack, 0, stackLayers.length);
    dctx.drawImage(stack.canvas, 0, 0);
    return dest;
  };
  phase = 0;
  const stackPrevious = paintStackFull();
  phase = 1;
  const stackExpected = paintStackFull();
  const stackActual = surface();
  const sctx = stackActual.getContext('2d');
  sctx.drawImage(stackPrevious, 0, 0);
  sctx.save();
  sctx.beginPath();
  sctx.rect(region.x, region.y, region.width, region.height);
  sctx.clip();
  sctx.fillStyle = '#ffffff';
  sctx.fillRect(region.x, region.y, region.width, region.height);
  const owner = { current: null };
  const stack = beginAdjustmentStack(sctx, stackLayers, W, H, owner, true);
  stack.save();
  stack.beginPath();
  stack.rect(region.x, region.y, region.width, region.height);
  stack.clip();
  stack.clearRect(0, 0, W, H);
  stackPainter()(stack, 0, stackLayers.length, region);
  stack.restore();
  sctx.drawImage(stack.canvas, 0, 0);
  sctx.restore();
  const stackRoi = maxDiff(stackActual, stackExpected);

  return { predicates, fullPaintOps, regionalOps, roi, stackRoi };
}

app.whenReady().then(async () => {
  const source = buildSync({
    stdin: {
      contents: "export { createBandPainter } from './src/components/stage/createBandPainter';" +
        "export { stageFeatures, hasActiveAdjustment, canClipPost } from './src/components/stage/stageFeatures';" +
        "export { beginAdjustmentStack } from './src/utils/adjustmentStack';",
      resolveDir: process.cwd()
    },
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'paint',
    define: { 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const result = await win.webContents.executeJavaScript(source + '\n(' + compare + ')(paint)');
  console.log(result);
  assert.deepEqual(result.predicates, {
    disabledStack: true, disabledVeto: false, disabledClip: true,
    invisibleStack: false, invisibleVeto: false, invisibleClip: true,
    activeVeto: true, tonalVeto: true, zeroedVeto: false,
    noneVeto: false, noneClip: true
  });
  assert.ok(result.fullPaintOps > 0, 'full paint sanity: scratch ops are full-canvas');
  assert.equal(result.regionalOps, 0, 'regional pen-up paint must not touch full-canvas scratch');
  assert.deepEqual(result.roi, { max: 0, diffs: 0 }, 'mask/clip/blend ROI must be pixel-exact');
  assert.deepEqual(result.stackRoi, { max: 0, diffs: 0 }, 'disabled-adjustment stack ROI must be pixel-exact');
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
