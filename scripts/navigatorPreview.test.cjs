const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

// Run the panel's actual effects with a manual clock and a two-slice renderer.
const source = fs.readFileSync(require.resolve('../src/components/NavigatorPanel.tsx'), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX
} });

const filterSource = fs.readFileSync(require.resolve('../src/components/canvas/navigatorFilters.ts'), 'utf8');
const filterCode = ts.transpileModule(filterSource, {compilerOptions:{
  target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS
}}).outputText;

function fixture(canvasWidth = 64, canvasHeight = 64) {
  const frames = new Map();
  const timers = new Map();
  const effects = [];
  const presented = [];
  const steps = [];
  const composed = [];
  let id = 0;
  let state = {
    activeSceneId: 'a', currentFrame: 1, canvasWidth, canvasHeight,
    layers: [0], zoom: 1, isPlaying: false
  };
  let notify;
  const store = select => select(state);
  store.getState = () => state;
  store.subscribe = fn => {
    notify = fn;
    return () => { notify = undefined; };
  };
  const canvas = {
    getContext: () => ({
      clearRect() {},
      drawImage: buffer => presented.push(buffer.version)
    })
  };
  const react = {
    useEffect: fn => effects.push(fn),
    useRef: () => ({ current: canvas }),
    useState(initial) {
      const value = typeof initial === 'function' ? initial() : initial;
      return [value?.vw === 0 ? { w: 100, h: 80, vw: 300, vh: 200 } : value, () => {}];
    }
  };
  const ink = [], applied = [];
  function* frameSlices(buffer, layers, frame, width, height, bg, camera, post, capture, options) {
    if(layers[0].frames){
      const ctx = {canvas:{width,height},save(){},restore(){},clearRect(){},drawImage(src){this.canvas.value=src.value;}};
      const paint = options.painter(layers[0]);
      for(const stroke of layers[0].frames[frame]) paint(ctx,stroke);
      buffer.version=ctx.canvas.value;
      yield;
      return;
    }
    buffer.version = layers[0];
    composed.push([width, height]);
    steps.push(layers[0]);
    yield;
    steps.push(layers[0]);
  }
  class Matrix {
    a=1; b=0;
    scale(n) { this.a*=n; return this; }
    translate() { return this; }
    rotate() { return this; }
    inverse() { return this; }
    transformPoint(p) { return p; }
  }
  const window = {
    setTimeout(fn, delay) { timers.set(++id, { fn, delay }); return id; }
  };
  const exports = {};
  const modules = {
    './canvas/navigatorTrace':{traceNavigator:job=>({pause(){},done:()=>job.next().done})},
    './canvas/postComparison': { usePostComparison: { getState: () => ({owner:null}), subscribe: () => () => {} } },
    '../utils/postProcessUtils': { hasActivePostProcess: pp => !!pp?.enabled },
    './canvas/navigatorDocumentBounds': { *bounds(s){ return {x:0,y:0,w:s.canvasWidth,h:s.canvasHeight}; } },
    '../store/layerPresentation': {pixelRevision: layers => layers,  artworkLayers: layers => layers },
    react,
    './canvas/navigatorVisibility': require('../src/components/canvas/navigatorVisibility.ts'),
    './stage/postProjection': { borrowPost:()=>undefined },
    'react/jsx-runtime': { jsx() {}, jsxs() {} },
    'zustand/react/shallow': { useShallow: fn => fn },
    '../store/useHarmonyStore': { useHarmonyStore: store },
    '../utils/frameRenderer': { frameSlices },
    '../utils/canvasPaper': { hasTransparentPaper: () => true, paperColor: () => null }
  };
  const apply = (src,dst,cfg)=>{
    applied.push(cfg);
    dst.value=src.value+(cfg.h ?? cfg.gamma ?? cfg.radius);
  };
  const renderStroke = (ctx,stroke)=>{ ink.push(stroke); ctx.canvas.value=stroke.value; };
  const deps = {
    '../../utils/variableRibbon':{previewTargets:new WeakSet()},
    '../../store/filterTargets':{filterTargetIds:(_,id)=>new Set([id])},
    '../../utils/strokeAssets':require('../src/utils/strokeAssets.ts'),
    '../../utils/layerBitmapGovernor':{drawPreviewBitmap:()=>false},
    '../../utils/canvasRenderer':{getEffectiveCelSourceFrame:(_,f)=>f,renderStroke,getInterpolatedLayerTransform:()=>({x:0,y:0,scale:1,rotation:0}),getEffectiveFrameStrokes:(l,f)=>l.frames[f]},
    '../../utils/layerResolver':{bandAssetsReady:()=>true},
    '../../utils/tonalCurve':{applyTonalCurve:c=>c},
    '../../utils/hsvUtils':{isNoopHsv:()=>false,applyHslToCanvas:apply},
    '../../utils/levelsUtils':{isNoopLevels:()=>false,applyLevelsToCanvas:apply},
    '../../utils/blurUtils':{isNoopBlur:()=>false,applyBlurToCanvas:apply},
    './infiniteView':{viewportLayer:()=>({paintCommitted:renderStroke})}
  };
  require('node:vm').runInNewContext(filterCode,{
    exports:modules['./canvas/navigatorFilters']={}, require:name=>deps[name],
    document:{createElement:()=>{const c={getContext:()=>({drawImage:src=>{c.value=src.value;}})};return c;}}
  });
  require('node:vm').runInNewContext(outputText, {
    exports, require: name => modules[name] ?? {}, window,
    document: { createElement: () => ({}) },
    DOMMatrix: Matrix, devicePixelRatio: 1, performance: { now: () => 0 },
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame: key => frames.delete(key),
    clearTimeout: key => timers.delete(key)
  });
  exports.default();
  const dispose = effects.at(-1)();
  function take(queue) {
    assert.equal(queue.size, 1);
    const [[key, value]] = queue;
    queue.delete(key);
    return value;
  }
  return {
    ink, applied, window, presented, steps, composed, frames, timers, dispose,
    update(patch) {
      const previous = state;
      state = { ...state, ...patch };
      notify(state, previous);
    },
    frame: () => take(frames)(),
    wait(delay = 120) {
      const task = take(timers);
      assert.equal(task.delay, delay);
      task.fn();
    }
  };
}

test('drawing pauses a slice without polling every animation frame and resumes after cancellation', () => {
  const f = fixture();
  f.frame();
  f.window.__celsketchDrawing = true;
  f.frame();
  assert.equal(f.frames.size, 0);
  f.wait();
  assert.deepEqual(f.steps, [0]);
  f.window.__celsketchDrawing = false;
  f.wait();
  assert.deepEqual(f.presented, [0]);
  f.dispose();
});

test('new ink supersedes an unfinished refresh and only the latest version is presented', () => {
  const f = fixture();
  f.frame();
  f.frame();
  f.update({ layers: [1] });
  f.wait();
  f.update({ layers: [2] });
  f.update({ layers: [3] });
  f.frame();
  assert.deepEqual(f.presented, [0]);
  f.wait();
  f.frame();
  assert.deepEqual(f.steps, [0, 0, 1, 3, 3]);
  assert.deepEqual(f.presented, [0, 3]);
  f.dispose();
});

test('playback finishes its current preview and unmount cancels the next pass', () => {
  const f = fixture();
  f.frame();
  f.frame();
  f.update({ isPlaying: true, layers: [1] });
  f.wait(250);
  f.update({ currentFrame: 2, layers: [2] });
  f.frame();
  assert.deepEqual(f.presented, [0, 1]);
  assert.equal(f.timers.size, 1);
  f.dispose();
  assert.equal(f.timers.size + f.frames.size, 0);
});

test('a scene switch during a paused slice never publishes the previous scene', () => {
  const f = fixture();
  f.frame();
  f.window.__celsketchDrawing = true;
  f.frame();
  f.update({ activeSceneId: 'b', layers: [1] });
  f.window.__celsketchDrawing = false;
  f.wait();
  f.wait();
  f.frame();
  assert.deepEqual(f.presented, [1]);
  f.dispose();
});

test('closing while drawing releases the pending resume timer', () => {
  const f = fixture();
  f.frame();
  f.window.__celsketchDrawing = true;
  f.frame();
  assert.equal(f.timers.size, 1);
  f.dispose();
  assert.equal(f.timers.size + f.frames.size, 0);
});

test('continuous edits cannot starve the navigator on a slow scene', () => {
  const f = fixture();
  f.frame();
  f.frame();
  f.update({ layers: [1] });
  f.wait();
  f.update({ layers: [2] });
  f.frame();
  f.wait();
  f.update({ layers: [3] });
  f.frame();
  assert.deepEqual(f.presented, [0, 2]);
  f.wait();
  f.frame();
  assert.deepEqual(f.presented, [0, 2, 3]);
  f.dispose();
});

test('post processing coalesces edits and publishes the latest revision',()=>{
  const f=fixture();
  f.frame();
  f.frame();
  f.update({layers:[1],postProcess:{enabled:true}});
  f.update({layers:[2]});
  f.wait(250);
  f.frame();
  assert.deepEqual(f.presented,[0,2]);
  f.dispose();
});

test('a 4K page composes at panel supersample size, not a fixed 2MP intermediate', () => {
  const f = fixture(3840, 2160);
  f.frame();
  f.frame();
  // Panel is 100x80 at DPR 1: display preview is 100x56, so the
  // intermediate stays within 1024px wide instead of 1920x1080.
  assert.equal(f.composed.length, 1);
  assert.ok(f.composed[0][0] <= 1024 && f.composed[0][1] <= 576, 'bounded: ' + f.composed);
  assert.deepEqual(f.presented, [0]);
  f.dispose();

  const small = fixture(64, 64);
  small.frame();
  small.frame();
  assert.deepEqual(small.composed, [[64, 64]], 'small pages still compose native');
  small.dispose();
});

test('filter changes coalesce, reuse raw ink and cancel an unfinished pass on close',()=>{
  const f=fixture(1000,800);
  f.frame(); f.frame();
  const layers=[{id:'a',frames:{1:[{value:4},{value:10}]}}];
  f.update({layers,activeLayerId:'a',hsvPreview:{h:1}});
  f.update({hsvPreview:{h:7}});
  f.frame(); f.frame();
  assert.deepEqual(f.presented,[0,17]);
  assert.equal(f.applied.length,1);
  f.update({hsvPreview:null,levelsPreview:{gamma:2}});
  f.frame(); f.frame();
  assert.deepEqual(f.presented,[0,17,12]);
  f.update({levelsPreview:null,blurPreview:{mode:'motion',radius:20}});
  f.frame();
  assert.ok(Math.abs(f.applied.at(-1).radius-3)<1e-6);
  f.update({blurPreview:{mode:'radial',radius:20}});
  f.frame(); f.frame();
  assert.equal(f.applied.at(-1).radius,20);
  assert.deepEqual(f.presented,[0,17,12]);
  assert.equal(f.ink.length,2);
  f.update({blurPreview:null});
  f.frame(); f.frame();
  assert.equal(f.presented.at(-1),10);
  assert.ok(!f.presented.includes(30));
  f.dispose();
  assert.equal(f.frames.size+f.timers.size,0);
});
