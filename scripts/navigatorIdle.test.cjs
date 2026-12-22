const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const panel = readFileSync(require.resolve('../src/components/NavigatorPanel.tsx'), 'utf8');
const { outputText } = ts.transpileModule(panel, { compilerOptions: {
  target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX
}});

function mount() {
  let now = 1, id = 0, notify;
  let state = { activeSceneId:'scene', layers:[0], currentFrame:1, zoom:1,
    canvasWidth:128, canvasHeight:128, isPlaying:false };
  const tasks = new Map(), painted = [], published = [], effects = [];
  const queue = (kind, fn, delay) => {
    tasks.set(++id, {kind, fn, delay});
    return id;
  };
  const cancel = key => tasks.delete(key);
  const window = {
    requestIdleCallback: (fn, opts) => queue('idle', fn, opts.timeout),
    cancelIdleCallback: cancel,
    setTimeout: (fn, delay) => queue('timer', fn, delay)
  };
  const store = select => select(state);
  store.getState = () => state;
  store.subscribe = fn => { notify = fn; return () => { notify = undefined; }; };
  const canvas = {getContext: () => ({
    clearRect() {}, drawImage(buffer) { published.push(buffer.version); }
  })};
  const modules = {
    './canvas/navigatorTrace':{traceNavigator:job=>({pause(){},done:()=>job.next().done})},
    './canvas/postComparison': { usePostComparison: { getState: () => ({owner:null}), subscribe: () => () => {} } },
    '../utils/postProcessUtils': { hasActivePostProcess: pp => !!pp?.enabled },
    react: {
      useEffect: fn => effects.push(fn),
      useRef: () => ({current:canvas}),
      useState(initial) {
        const value = typeof initial === 'function' ? initial() : initial;
        return [value?.vw === 0 ? {w:128,h:128,vw:512,vh:512} : value, () => {}];
      }
    },
    'react/jsx-runtime': {jsx(){}, jsxs(){}},
    'zustand/react/shallow': {useShallow: fn => fn},
    '../store/useHarmonyStore': {useHarmonyStore:store},
    './canvas/navigatorDocumentBounds': { *bounds(s){ return {x:0,y:0,w:s.canvasWidth,h:s.canvasHeight}; } },
    '../store/layerPresentation': {pixelRevision: layers => layers, artworkLayers: layers => layers},
    './canvas/navigatorVisibility': require('../src/components/canvas/navigatorVisibility.ts'),
    './stage/postProjection': {borrowPost: () => undefined},
    '../utils/canvasPaper': {hasTransparentPaper: () => true, paperColor: () => null},
    '../utils/frameRenderer': {
      *frameSlices(buffer, layers) {
        painted.push(layers[0]);
        yield;
        buffer.version = layers[0];
      }
    }
  };
  class Matrix {
    scale(){return this} translate(){return this} rotate(){return this}
    inverse(){return this} transformPoint(p){return p}
  }
  const exports = {};
  runInNewContext(outputText, {
    exports, require: key => modules[key] || {}, window, performance:{now:()=>now},
    devicePixelRatio:1, DOMMatrix:Matrix, document:{createElement:()=>({})},
    requestAnimationFrame: fn => queue('frame',fn), cancelAnimationFrame:cancel,
    clearTimeout:cancel
  });
  exports.default();
  const dispose = effects.at(-1)();
  function run(kind, delay, elapsed=0, budget=10) {
    assert.equal(tasks.size, 1);
    const [[key, task]] = tasks;
    assert.equal(task.kind, kind);
    assert.equal(task.delay, delay);
    tasks.delete(key);
    now += kind === 'timer' ? delay : elapsed;
    task.fn({didTimeout: elapsed >= delay, timeRemaining:()=>budget});
  }
  run('frame');
  run('frame');
  assert.deepEqual(published,[0]);
  return {window, published, painted, tasks, dispose, run,
    update(version, patch={}) {
      const prev=state;
      state={...prev,layers:[version],...patch};
      notify(state,prev);
    }
  };
}

test('short idle periods keep one deadline and coalesce edits before rasterization', () => {
  const f=mount();
  f.update(1);
  f.run('timer',120);
  f.run('idle',100,30,1);
  f.update(2);
  f.run('idle',70,40,2);
  assert.deepEqual(f.painted,[0]);
  f.run('idle',30,30,0);
  assert.deepEqual(f.painted,[0,2]);
  assert.deepEqual(f.published,[0]);
  f.run('idle',100);
  assert.deepEqual(f.published,[0,2]);
  f.dispose();
});

test('long strokes never spin at the post-processing deadline or publish mid-stroke', () => {
  const f=mount();
  f.update(1,{postProcess:{enabled:true}});
  f.window.__celsketchDrawing=true;
  f.run('timer',250);
  for(let i=0;i<10;i++) f.run('timer',120);
  assert.deepEqual(f.painted,[0]);
  f.window.__celsketchDrawing=false;
  f.run('timer',120);
  f.run('idle',100);
  f.window.__celsketchDrawing=true;
  f.run('idle',100,100,0);
  assert.deepEqual(f.published,[0]);
  f.window.__celsketchDrawing=false;
  f.run('timer',120);
  f.run('idle',100);
  assert.deepEqual(f.published,[0,1]);
  f.dispose();
});

test('unmount cancels pending idle work and playback keeps the frame path', () => {
  const f=mount();
  f.update(1,{isPlaying:true});
  f.run('timer',250);
  f.run('frame');
  assert.deepEqual(f.published,[0,1]);
  f.update(2,{isPlaying:false});
  f.run('timer',120);
  f.run('idle',100);
  assert.equal(f.tasks.size,1);
  f.dispose();
  assert.equal(f.tasks.size,0);
});

test('scene changes discard an idle continuation before publishing', () => {
  const f=mount();
  f.update(1);
  f.run('timer',120);
  f.run('idle',100);
  f.update(2,{activeSceneId:'next'});
  f.run('idle',100);
  assert.deepEqual(f.published,[0]);
  f.run('timer',120);
  f.run('frame');
  assert.deepEqual(f.published,[0,2]);
  f.dispose();
});
