const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { buildSync } = require('esbuild');

// Exercise the hook and real move planner with a deterministic DOM and frame clock.
const source = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/components/useLayerDrag.ts')],
  bundle: true, write: false, format: 'iife', globalName: 'drag',
  external: ['react', '../store/storeHelpers', '../store/useHarmonyStore', '*.css']
}).outputFiles[0].text;

function fixture() {
  const listeners = new Map();
  const frames = new Map();
  let sequence = 0;
  const counts = { hits: 0, scans: 0 };
  const layers = ['a', 'b', 'c'].map(id => ({ id, name: id, type: 'drawing' }));
  let state = {
    layers, activeSceneId: 'scene', activeLayerId: 'a', selectedLayerIds: ['a'],
    undoStack: [], redoStack: []
  };
  const store = {
    getState: () => state,
    setState: fn => { state = { ...state, ...fn(state) }; }
  };
  const list = {
    dataset: {}, scrollTop: 0,
    contains: node => rows.includes(node),
    querySelectorAll() { counts.scans++; return rows; },
    getBoundingClientRect: () => ({ top: 0, bottom: 120, left: 0, right: 200 }),
    setPointerCapture() {}, hasPointerCapture: () => false
  };
  const rows = layers.map(({ id }, index) => ({
    dataset: { moveLayer: id }, isConnected: true,
    closest(selector) {
      if (selector === '[data-layer-list]') return list;
      if (selector === '[data-move-layer]') return this;
      return null;
    },
    getBoundingClientRect: () => ({
      top: index * 40, bottom: index * 40 + 40, height: 40, left: 0, right: 200
    })
  }));
  const sandbox = {
    require(name) {
      if (name === 'react') return { useCallback: fn => fn, useRef: () => ({}), useEffect() {} };
      if (name.endsWith('useHarmonyStore')) return { useHarmonyStore: store };
      if (name.endsWith('storeHelpers')) return { makeSnapshot: s => ({ layers: s.layers }) };
      if (name.endsWith('.css')) return {};
      throw Error(name);
    },
    innerWidth: 800, innerHeight: 600,
    requestAnimationFrame(fn) { frames.set(sequence, fn); return sequence++; },
    cancelAnimationFrame(id) { frames.delete(id); },
    window: {
      addEventListener: (name, fn) => listeners.set(name, fn),
      removeEventListener: name => listeners.delete(name),
      setTimeout: fn => fn()
    },
    document: {
      body: { append() {} },
      createElement: () => ({ dataset: {}, style: {}, offsetWidth: 60, remove() {} }),
      elementFromPoint(x, y) { counts.hits++; return rows[Math.floor(y / 40)] ?? null; }
    }
  };
  vm.runInNewContext(source, sandbox);
  sandbox.drag.useLayerDrag()({
    button: 0, isPrimary: true, pointerId: 1, currentTarget: rows[0], target: rows[0],
    clientX: 80, clientY: 10, pointerType: 'mouse'
  });
  function send(type, y) {
    listeners.get(type)({
      type, pointerId: 1, clientX: 80, clientY: y, key: 'Escape',
      preventDefault() {}, stopPropagation() {}
    });
  }
  function tick() {
    const [id, fn] = frames.entries().next().value;
    frames.delete(id);
    fn();
  }
  return { counts, frames, list, rows, send, tick, state: store.getState };
}

test('moves share one hit test per frame and reuse the hit row', () => {
  const { send, tick, frames, counts, rows } = fixture();
  for (const y of [50, 60, 70]) send('pointermove', y);
  assert.equal(frames.size, 1);
  tick();
  assert.equal(rows[1].dataset.dropEdge, 'after');
  send('pointermove', 72);
  tick();
  assert.deepEqual(counts, { hits: 2, scans: 1 });
  send('pointercancel', 72);
  assert.equal(rows[1].dataset.dropEdge, undefined);
});

test('release before the frame commits the release target once', () => {
  const { send, frames, state } = fixture();
  send('pointermove', 70);
  send('pointerup', 110);
  assert.equal(frames.size, 0);
  assert.equal(state().layers.map(l => l.id).join(''), 'bca');
  assert.equal(state().undoStack.length, 1);
});

test('edge scroll continues during movement and stops on departure or Escape', () => {
  const { send, tick, frames, list, state } = fixture();
  send('pointermove', 110);
  tick();
  send('pointermove', 111);
  tick();
  assert.equal(list.scrollTop, 7);
  send('pointermove', 70);
  tick();
  assert.equal(list.scrollTop, 7);
  assert.equal(frames.size, 0);
  send('pointermove', 110);
  tick();
  send('keydown');
  assert.equal(frames.size, 0);
  assert.equal(state().undoStack.length, 0);
  assert.equal(list.dataset.layerDragging, undefined);
});
