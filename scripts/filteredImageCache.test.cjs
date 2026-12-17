const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');

const filename = require.resolve('../src/utils/filteredImageCache.ts');
const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
});
const hue = h => ({ h, s: 0, v: 0 });
const levels = [{ blackPoint: 5, whitePoint: 255, gamma: 1, brightness: 0, contrast: 0 }];
const stroke = filters => ({ tool: 'image', imageDataUrl: 'data:image/png;base64,AA', ...filters });
function fixture() {
  const state = { layers: [], activeSceneId: 'a', openScenes: [{ id: 'a', layers: [] }] };
  const image = { width: 4096, height: 4096, getAttribute: () => stroke().imageDataUrl };
  const resize = (src, dst) => { dst.width = src.width; dst.height = src.height; };
  const imports = {
    './hsvUtils': { applyHslToCanvas: resize },
    './levelsUtils': { applyLevelsToCanvas: resize }
  };
  const idle = new Map();
  let next = 0;
  function schedule(fn) {
    const id = next++;
    idle.set(id, fn);
    return id;
  }
  const cancel = id => idle.delete(id);
  const api = {};
  new Function('exports', 'require', 'document', 'requestIdleCallback', 'cancelIdleCallback', outputText)(
    api, id => imports[id], { createElement: () => ({}) }, schedule, cancel
  );
  let listener;
  const memory = {};
  const dependencies = {
    './useHarmonyStore': { useHarmonyStore: {
      getState: () => state,
      subscribe(fn) { listener = fn; return () => { listener = undefined; }; }
    } },
    '../utils/filteredImageCache': api,
    '../utils/layerResolver': { retainSceneImages: () => [image] }
  };
  const code = ts.transpileModule(readFileSync(require.resolve('../src/store/sceneMemory.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  new Function('exports', 'require', 'requestIdleCallback', 'cancelIdleCallback', code)(
    memory, id => dependencies[id], schedule, cancel
  );
  const stop = memory.watchSceneMemory();
  return { state, image, api, idle, stop, watch: memory.watchSceneMemory,
    close() {
      const previous = { openScenes: [...state.openScenes] };
      state.openScenes.pop();
      listener(state, previous);
    },
    get: (steps, lvl = []) => api.getFilteredImage(image, steps, lvl),
    flush() {
      assert.equal(idle.size, 1);
      const [id, fn] = idle.entries().next().value;
      idle.delete(id);
      return fn();
    } };
}

test('four cumulative 4K edits release three obsolete surfaces and restore the byte budget', async () => {
  const { state, get, flush, api } = fixture();
  const steps = [];
  const frames = Array.from({ length: 4 }, () => {
    steps.push(hue(5));
    return get(steps);
  });
  state.layers = [{ frames: { 1: [stroke({ hsvFilters: steps })] } }];
  await flush();
  assert.deepEqual(frames.map(f => f.width * f.height * 4 / 2 ** 20), [0, 0, 0, 64]);
  for (let i = 0; i < 3; i++) api.getFilteredImage({ width: 4096, height: 4096 }, steps, []);
  assert.strictEqual(get(steps), frames[3]);
});

test('live frames, legacy HSV and background tabs retain distinct variants until close', async () => {
  const { state, get, close, flush } = fixture();
  const a = get([hue(1)]), b = get([hue(1)], levels), c = get([], levels), stale = get([hue(4)]);
  state.layers = [{ frames: { 1: [stroke({ hsvFilter: hue(1) })],
    20: [stroke({ hsvFilters: [hue(1)], levelsFilters: levels })] } }];
  state.openScenes = [
    { id: 'a', layers: [{ frames: { 1: [stroke({ hsvFilter: hue(4) })] } }] },
    { id: 'b', layers: [{ frames: { 1: [stroke({ levelsFilters: levels })] } }] }
  ];
  await flush();
  assert.equal(stale.width, 0);
  assert.strictEqual(get([hue(1)]), a);
  assert.strictEqual(get([hue(1)], levels), b);
  assert.strictEqual(get([], levels), c);
  close();
  await flush();
  await flush();
  assert.deepEqual([a.width, b.width, c.width], [4096, 4096, 0]);
});

test('unmatched preview sources are preserved', async () => {
  const { get, flush } = fixture();
  const a = get([hue(1)]), b = get([hue(2)]);
  await flush();
  assert.deepEqual([a.width, b.width], [4096, 4096]);
});

test('watcher cleanup cancels idle work and detaches the getter until remount', () => {
  const { state, get, idle, stop, watch, flush } = fixture();
  state.layers = [{ frames: { 1: [stroke({ hsvFilter: hue(1) })] } }];
  const kept = get([hue(1)]), old = get([hue(2)]);
  assert.equal(idle.size, 1);
  stop();
  assert.equal(idle.size, 0);
  get([hue(3)]);
  assert.equal(idle.size, 0);
  const cleanup = watch();
  get([hue(4)]);
  flush();
  assert.deepEqual([kept.width, old.width], [4096, 0]);
  cleanup();
});
