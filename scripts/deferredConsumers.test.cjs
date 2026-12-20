const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./deferredHarness.cjs');

const tick = () => new Promise(resolve => setImmediate(resolve));

test('autosave tick during a stroke retries after quiet instead of waiting an interval', async () => {
  const h = harness();
  const listeners = new Set();
  const state = {
    autoSaveEnabled: true, autoSaveIntervalSec: 60, activeSceneId: 'a',
    showWelcome: false, isDirty: true, isPlaying: false, layers: [1],
    setLastAutoSaveTime() {}
  };
  const store = selector => selector(state);
  store.getState = () => state;
  store.subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  let effect, intervalFn, saves = 0;
  h.sandbox.window.harmonyAPI = {};
  h.sandbox.window.setInterval = fn => { intervalFn = fn; return 1; };
  h.sandbox.window.clearInterval = () => {};
  const { useAutoSave } = h.load('../src/useAutoSave.ts', {
    react: {useEffect: fn => { effect = fn; }, useRef: initial => ({current: initial})},
    './store/useHarmonyStore': {useHarmonyStore: store},
    './utils/projectSave': {
      matchesSave: () => false,
      saveProject: async () => { saves++; return {status: 'auto', snapshot: {}, savedToProject: false}; }
    }
  });
  useAutoSave();
  const dispose = effect();

  h.sandbox.__celsketchDrawing = true;
  intervalFn();
  h.advance(5000);
  h.idle();
  await tick();
  assert.equal(saves, 0, 'no save while drawing, however long the stroke');

  h.sandbox.__celsketchDrawing = false;
  h.advance(90);
  assert.equal(h.idles.size, 1);
  // Edição no quiet empurra o save; rajada coalesce num save só.
  const prev = {...state};
  state.layers = [2];
  listeners.forEach(fn => fn(state, prev));
  h.advance(599);
  h.idle();
  await tick();
  assert.equal(saves, 0);
  h.advance(1);
  h.idle();
  await tick();
  assert.equal(saves, 1);

  // Sem edição nova, tick não salva; dispose cancela pendências.
  state.isDirty = false;
  intervalFn();
  h.advance(60000);
  h.idle();
  await tick();
  assert.equal(saves, 1);
  dispose();
  assert.equal(listeners.size, 0);
});

test('playback warmup waits quiet, one frame per idle slice, pauses while drawing', () => {
  const h = harness();
  const rendered = [], stored = [];
  let prepares = 0;
  h.sandbox.document = {createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({drawImage() {}})
  })};
  const { schedulePlaybackWarmup } = h.load('../src/components/canvas/playbackWarmup.ts', {
    '../../utils/canvasRenderer': {
      renderFrameToCanvas: (canvas, layers, frame) => rendered.push(frame)
    },
    '../../utils/bitmapBudget': {playbackCacheLayout: () => ({cw: 100, ch: 50, maxPlaybackFrames: 10})},
    '../../utils/postProcessUtils': {hasActivePostProcess: () => false}
  });
  const cache = {
    prepare: () => prepares++,
    canWarm: frame => !stored.includes(frame),
    storeWarm: frame => stored.push(frame)
  };
  const scene = {layers: [], postProcess: {}, cameraViewMode: false, width: 100, height: 50,
    imageTick: 0, activeLayerId: 'l', currentFrame: 2, totalFrames: 8};
  const cancel = schedulePlaybackWarmup(cache, scene);
  h.advance(499);
  h.idle();
  assert.deepEqual(rendered, [], 'nothing before the quiet period');
  h.advance(1);
  h.idle();
  assert.deepEqual(rendered, [3]);
  assert.equal(prepares, 1);
  h.idle();
  assert.deepEqual(rendered, [3, 4], 'one frame per idle slice');

  h.sandbox.__celsketchDrawing = true;
  h.advance(10000);
  h.idle();
  assert.deepEqual(rendered, [3, 4], 'warmup pauses with the pen down');
  h.sandbox.__celsketchDrawing = false;
  h.advance(90);
  h.idle();
  assert.deepEqual(rendered, [3, 4, 5]);

  cancel();
  h.advance(10000);
  h.idle();
  assert.deepEqual(rendered, [3, 4, 5], 'cancel stops pending warmup');
  assert.deepEqual(stored, rendered);
});

test('timelapse captures every pen-up in order, deferred; flush drains now', async () => {
  const h = harness();
  const rendered = [], appended = [];
  const state = {layers: ['v0'], currentFrame: 1, canvasWidth: 100, canvasHeight: 50,
    projectName: 'Cena', timelapseRootDir: null, activeSceneId: 'a', timelapseRecording: true};
  const store = {getState: () => state, setState: patch => Object.assign(state, patch)};
  h.sandbox.window.alert = () => {};
  h.sandbox.document = {createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({drawImage() {}}),
    toBlob: resolve => resolve({})
  })};
  const { useTimelapseCapture, flushRecording } = h.load('../src/components/canvas/useTimelapseCapture.ts', {
    react: {
      useMemo: fn => fn(),
      useEffect: () => {},
      useCallback: fn => fn
    },
    '../../store/useHarmonyStore': {useHarmonyStore: store},
    '../../utils/canvasRenderer': {
      renderFrameToCanvas: (canvas, layers) => rendered.push(layers[0])
    },
    '../../utils/frameRenderer': {frameSlices: function* () {}},
    '../../store/recordings': {
      appendFrame: async (id, blob) => appended.push(id),
      currentReel: () => 'reel',
      flushRecording: async () => appended.push('copies-flushed')
    }
  });
  const captureStep = useTimelapseCapture(true);

  // Rajada de três pen-ups: nenhum render colado no pen-up.
  for (const version of ['v1', 'v2', 'v3']) {
    state.layers = [version];
    captureStep();
    h.advance(100);
  }
  h.idle();
  await tick();
  assert.deepEqual(rendered, [], 'quiet restarted by each pen-up');

  h.advance(150);
  h.idle();
  await tick();
  assert.deepEqual(rendered, ['v1'], 'one capture per idle slice');
  h.idle();
  await tick();
  h.idle();
  await tick();
  assert.deepEqual(rendered, ['v1', 'v2', 'v3'], 'every frame kept, in order');
  assert.deepEqual(appended, ['reel', 'reel', 'reel']);

  // Flush (fechar/exportar) ignora quiet, idle e caneta no papel.
  h.sandbox.__celsketchDrawing = true;
  state.layers = ['v4'];
  captureStep();
  state.layers = ['v5'];
  captureStep();
  await flushRecording();
  assert.deepEqual(rendered, ['v1', 'v2', 'v3', 'v4', 'v5']);
  assert.equal(appended.at(-1), 'copies-flushed');
});

test('timelapse on a large page renders in slices and pauses while drawing', async () => {
  const h = harness();
  const slices = [], appended = [];
  let syncRenders = 0;
  const state = {layers: ['v1'], currentFrame: 1, canvasWidth: 3840, canvasHeight: 2160,
    projectName: 'Cena', timelapseRootDir: null, activeSceneId: 'a', timelapseRecording: true};
  const store = {getState: () => state, setState: patch => Object.assign(state, patch)};
  h.sandbox.window.alert = () => {};
  h.sandbox.document = {createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({drawImage() {}}),
    toBlob: resolve => resolve({})
  })};
  const { useTimelapseCapture } = h.load('../src/components/canvas/useTimelapseCapture.ts', {
    react: {useMemo: fn => fn(), useEffect: () => {}, useCallback: fn => fn},
    '../../store/useHarmonyStore': {useHarmonyStore: store},
    '../../utils/canvasRenderer': {renderFrameToCanvas: () => syncRenders++},
    '../../utils/frameRenderer': {frameSlices: function* (canvas, layers, frame, w, hh) {
      slices.push(['start', w, hh]);
      yield;
      slices.push(['middle']);
      yield;
      slices.push(['end']);
    }},
    '../../store/recordings': {
      appendFrame: async id => appended.push(id),
      currentReel: () => 'reel',
      flushRecording: async () => {}
    }
  });
  const captureStep = useTimelapseCapture(true);
  captureStep();
  h.advance(250);
  h.idle();
  await tick();
  assert.deepEqual(slices, [['start', 3840, 2160]], 'first slice only, then it yields');
  assert.deepEqual(appended, []);

  // Pen down again mid-render: remaining slices wait instead of competing.
  h.sandbox.__celsketchDrawing = true;
  h.advance(1000);
  await tick();
  assert.deepEqual(slices, [['start', 3840, 2160]]);
  h.sandbox.__celsketchDrawing = false;
  h.advance(80);
  await tick();
  assert.deepEqual(slices, [['start', 3840, 2160], ['middle']]);
  h.advance(0);
  await tick();
  assert.deepEqual(slices, [['start', 3840, 2160], ['middle'], ['end']]);
  assert.deepEqual(appended, ['reel'], 'frame appended once, after the last slice');
  assert.equal(syncRenders, 0, 'large page never takes the synchronous full-res path');
});
