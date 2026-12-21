const {test} = require('node:test');
const assert = require('node:assert/strict');
const {harness} = require('./deferredHarness.cjs');

function stage() {
  const h = harness();
  const load = (name, mocks) => h.load('../src/components/stage/' + name, mocks);
  const ref = current => ({current});
  let reads = 0, commits = 0, pending;
  const buffer = {width: 16, height: 16, getContext() { reads++; return {}; }};
  const cache = {
    pendingLiveAdoption: () => pending,
    clearLiveAdoption: () => { pending = null; }
  };
  const adoption = load('finalizeLiveAdoption.ts', {
    '../../utils/layerHistoryCache': cache,
    '../../utils/liveBrush': {renderLiveStrokeIncremental() {}},
    '../../tiles/paintStats': {noteAdoptionReplay() {}}
  });
  const sealer = load('sealLiveAdoption.ts', {
    './finalizeLiveAdoption': adoption,
    '../../utils/layerHistoryCache': cache
  });
  const commit = load('commitDraftStroke.ts', {
    './finishStrokePoints': load('finishStrokePoints.ts')
  });
  const {usePointerRelease} = load('usePointerRelease.tsx', {
    react: {useCallback: fn => fn, useEffect() {}},
    './pointerOwner': {ownsPointer: () => true},
    './sealLiveAdoption': sealer,
    './finalizeLiveAdoption': adoption,
    './commitDraftStroke': commit
  });
  const gesture = {
    activePointer: ref(null), cameraDragRef: ref(null), draggingVpIndex: null,
    draftStrokeRef: ref(null), stabilizerCursorRef: ref(null), shiftLineAxisRef: ref(null),
    altHeld: false, setIsDrawing() {}
  };
  const surfaces = {
    liveAdoptionRef: ref(null), layerBitmapCacheRef: ref(new Map()), layerBufferRef: ref(buffer),
    liveStrokeIdRef: ref(null), liveStrokeRenderedCountRef: ref(0), liveDabStateRef: ref({})
  };
  const scene = {
    symmetryMode: 'none', isEcoMode: false, pushRecentColor() {}, captureTimelapseStep() {},
    addStroke() { commits++; }
  };
  const {handlePointerUp} = usePointerRelease({
    gesture, surfaces, scene, selection: {}, transformState: {}, crop: {},
    ruler: {ellipseRuler: {append: ref(null)}, connecting: ref(null), lineAnchor: ref(null)}
  });
  return {
    release(symmetryMode = 'none') {
      gesture.draftStrokeRef.current = {id: 'a', points: [{x: 1,y: 1}], tool: 'brush'};
      surfaces.liveAdoptionRef.current = {
        strokeId: 'a', kind: 'dab', symmetryMode, eco: false, width: 16, height: 16
      };
      pending = {strokeId: 'a', canvas: buffer, ready: false};
      handlePointerUp({altKey: false});
      return pending;
    },
    counts: () => ({reads, commits})
  };
}

test('ordinary pen-up seals once and a change of symmetry still invalidates live pixels', () => {
  const s = stage();
  for (let i = 0; i < 1000; i++) assert.equal(s.release().ready, true);
  assert.equal(s.release('vertical'), null);
  assert.deepEqual(s.counts(), {reads: 1000, commits: 1001});
});

test('independent idle consumers spread work without dropping a pending job', () => {
  const h = harness();
  const {createDeferredWork} = h.load('../src/utils/deferredWork.ts');
  const seen = [];
  for (const name of ['preview', 'save']) createDeferredWork(() => seen.push(name)).schedule();
  h.advance(120);
  h.idle();
  assert.deepEqual(seen, ['preview']);
  h.advance(16);
  h.idle();
  assert.deepEqual(seen, ['preview', 'save']);
});

test('autosave coalesces ticks during packing and cancels stale work on tab change', async () => {
  const h = harness();
  const state = {
    autoSaveEnabled: true, autoSaveIntervalSec: 5, isDirty: true,
    activeSceneId: 'a', layers: [1], setLastAutoSaveTime() {}
  };
  let tick, notify, dispose;
  const store = select => select(state);
  store.getState = () => state;
  store.subscribe = fn => {
    notify = fn;
    return () => {};
  };
  const saves = [];
  const gate = Promise.withResolvers();
  h.sandbox.harmonyAPI = {};
  h.sandbox.setInterval = fn => { tick = fn; };
  h.sandbox.clearInterval = () => {};
  h.load('../src/useAutoSave.ts', {
    react: {
      useEffect: fn => { dispose = fn(); },
      useRef: current => ({current})
    },
    './store/useHarmonyStore': {useHarmonyStore: store},
    './utils/projectSave': {
      matchesSave: snapshot => snapshot.layers === state.layers,
      async saveProject() {
        const snapshot = {...state};
        saves.push(snapshot.layers);
        await gate.promise;
        return {status: 'auto', snapshot};
      }
    }
  }).useAutoSave();
  tick();
  h.advance(600);
  h.idle();
  state.layers = [2];
  tick();
  tick();
  assert.equal(h.timers.size, 0);
  gate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  h.advance(600);
  h.idle();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(saves, [[1], [2]]);
  tick();
  assert.equal(h.timers.size, 0);
  state.layers = [3];
  tick();
  assert.equal(h.timers.size, 1);
  const prev = {...state};
  state.activeSceneId = 'b';
  notify(state, prev);
  assert.equal(h.timers.size, 0);
  dispose();
});

test('large empty cel tables travel in batches and worker release waits for idle pen-up', async t => {
  const h = harness();
  let terminated = 0;
  const messages = [];
  class Worker {
    postMessage(message) {
      messages.push(message);
      if ('count' in message) this.onmessage({data: {
        id: message.id, bytes: Uint8Array.of(80,75,1,2,3)
      }});
    }
    terminate() { terminated++; }
  }
  t.mock.method(performance, 'now', h.now);
  const originalWindow = global.window;
  const originalWorker = global.Worker;
  t.after(() => {
    global.window = originalWindow;
    global.Worker = originalWorker;
  });
  global.window = h.sandbox;
  global.Worker = Worker;
  const {packInBackground} = require('../src/utils/backgroundSave.ts');
  const frames = Object.fromEntries(Array.from({length: 4096}, (_, i) => [i + 1, []]));
  const project = {layers: [{frames}]};
  await packInBackground(project);
  const entries = messages.flatMap(m => m.entries || []);
  assert.deepEqual(entries[0].begin.frames, {});
  assert.equal(entries.filter(e => e.strokes).length, 4096);
  assert.ok(messages.every(m => !m.entries || m.entries.length <= 256));
  h.sandbox.__celsketchDrawing = true;
  h.advance(180000);
  h.idle();
  assert.equal(terminated, 0);
  h.sandbox.__celsketchDrawing = false;
  h.advance(500);
  await packInBackground(project);
  h.idle();
  assert.equal(terminated, 0, 'saving again cancels queued eviction');
  h.advance(180000);
  h.idle();
  assert.equal(terminated, 1);
});
