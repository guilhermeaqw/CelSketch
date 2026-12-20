const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

// Minimal hook runtime: enough to prove hover updates trigger no re-render
// (no state setter fires) while the Delete handler still sees the live hover.
function loadSelection() {
  const src = readFileSync(require.resolve('../src/components/timeline/useTimelineSelection.ts'), 'utf8');
  const { outputText } = ts.transpileModule(src, { compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
  const slots = [];
  let cursor = 0, renders = 0, keyHandler;
  const deleted = [];
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { value: initial };
      const slot = slots[i];
      return [slot.value, next => { renders++; slot.value = typeof next === 'function' ? next(slot.value) : next; }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(fn, deps) {
      const i = cursor++, prev = slots[i];
      if (prev && deps.every((d, j) => d === prev.deps[j])) return prev.fn;
      return (slots[i] = { fn, deps }).fn;
    },
    useMemo(fn, deps) {
      const i = cursor++, prev = slots[i];
      if (prev && deps.every((d, j) => d === prev.deps[j])) return prev.value;
      return (slots[i] = { value: fn(), deps }).value;
    },
    useEffect(fn, deps) {
      const i = cursor++, prev = slots[i];
      if (prev && deps.every((d, j) => d === prev.deps[j])) return;
      prev?.cleanup?.();
      slots[i] = { deps, cleanup: fn() };
    }
  };
  const state = { layers: [{ id: 'L1', type: 'drawing' }], activeSelectionPoly: null };
  const modules = {
    react,
    '../../store/storeHelpers': { hasAnyBlockingModal: () => false },
    '../../store/useHarmonyStore': { useHarmonyStore: { getState: () => ({
      ...state,
      deleteFrameRange: (layerId, start, end) => deleted.push([layerId, start, end]),
      deleteSelectedLayers: () => {}
    }) } },
    './timelineKeyboard': { frameDeletionTarget: (focus, sel, hover) =>
      sel ?? (hover ? { layerId: hover.layerId, start: hover.frame, end: hover.frame } : null) }
  };
  globalThis.window = {
    addEventListener: (name, fn) => { if (name === 'keydown') keyHandler = fn; },
    removeEventListener: () => {}
  };
  const sandbox = { exports: {}, require: name => modules[name], window: globalThis.window,
    HTMLInputElement: class {}, HTMLTextAreaElement: class {}, HTMLSelectElement: class {} };
  runInNewContext(outputText, sandbox);
  const hook = sandbox.exports.useTimelineSelection;
  const render = () => { cursor = 0; return hook(false, () => {}); };
  return { render, deleted, renders: () => renders,
    pressDelete: () => keyHandler({ key: 'Delete', target: {}, preventDefault() {} }) };
}

test('hovering timeline cells does not re-render, Delete still uses live hover', () => {
  const { render, deleted, renders, pressDelete } = loadSelection();
  let selection = render();
  const before = renders();
  for (let frame = 1; frame <= 200; frame++) {
    selection.setHoveredCell({ layerId: 'L1', frame });
    selection.setHoveredCell(prev => prev && prev.frame === frame ? null : prev);
    selection.setHoveredCell({ layerId: 'L1', frame });
  }
  assert.equal(renders(), before, 'hover must not fire any state setter');
  selection = render();
  pressDelete();
  assert.deepEqual(deleted, [['L1', 200, 200]]);
});

test('selection identity is stable across unrelated panel re-renders', () => {
  const { render } = loadSelection();
  const first = render();
  first.setHoveredCell({ layerId: 'L1', frame: 9 });
  assert.equal(render(), first, 'memoized tracks rely on this identity');
});

test('heavy timeline rows are memoized', () => {
  for (const file of ['TimelineTrack.tsx', 'TimelineLayerLabel.tsx']) {
    const src = readFileSync(require.resolve('../src/components/timeline/' + file), 'utf8');
    assert.match(src, /export const \w+ = memo\(function/);
  }
});
