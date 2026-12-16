const { test } = require('node:test');
const assert = require('node:assert/strict');
const current = require('../src/utils/layerResolver.ts');

// Reference traversal from before the optimization. Keep it independent of
// the new lookup code, including first-match semantics for duplicate IDs.
function* ancestors(layer, layers) {
  if (!layer.parentId) return;
  const seen = new Set([layer.id]);
  let id = layer.parentId;
  while (id && !seen.has(id)) {
    const parent = layers.find(candidate => candidate.id === id);
    if (!parent) return;
    seen.add(parent.id);
    yield parent;
    id = parent.parentId;
  }
}
const reference = {
  isLayerEffectivelyVisible(layer, layers) {
    if (layer.type === 'folder' || !layer.visible) return false;
    for (const parent of ancestors(layer, layers)) if (!parent.visible) return false;
    return !layers.some(l => l.type !== 'folder' && l.solo) || !!layer.solo;
  },
  getLayerEffectiveOpacity(layer, layers, frame, base = current.getInterpolatedLayerTransform(layer, frame).opacity) {
    for (const parent of ancestors(layer, layers)) base *= parent.opacity;
    return Math.max(0, Math.min(1, base));
  }
};

function stack(count, depth) {
  return Array.from({ length: count }, (_, i) => ({
    id: 'layer-' + i, type: i < depth ? 'folder' : 'drawing',
    visible: true, solo: false, opacity: i < depth ? 0.97 : 0.8,
    parentId: depth && i ? 'layer-' + (Math.min(i, depth) - 1) : null
  })).reverse();
}

function compare(layers) {
  for (const layer of layers) {
    const solo=layers.some(l=>l.solo && l.type!=='folder');
    assert.equal(current.isLayerEffectivelyVisible(layer, layers, solo),
      reference.isLayerEffectivelyVisible(layer, layers), layer.id);
    assert.equal(current.isLayerEffectivelyVisible(layer, layers),
      reference.isLayerEffectivelyVisible(layer, layers), layer.id);
    for (const base of [undefined, -0.3, 0.63, 2]) {
      assert.equal(current.getLayerEffectiveOpacity(layer, layers, 3, base),
        reference.getLayerEffectiveOpacity(layer, layers, 3, base), layer.id);
    }
  }
}

function groupedStack() {
  const layers = stack(600, 0);
  for (let i = 0; i < layers.length; i += 20) {
    layers[i].type = 'folder';
    for (let j = i + 1; j < i + 20; j++) layers[j].parentId = layers[i].id;
  }
  return layers;
}

test('distributed groups reflect edits and replacements without changing array identity', () => {
  const layers = groupedStack();
  compare(layers);
  layers[40].visible = false;
  layers[80] = { ...layers[80], opacity: 0.42 };
  layers[1].parentId = layers[80].id;
  layers[2].keyframes = { 1: { opacity: 0.1 }, 5: { opacity: 0.9 } };
  compare(layers);
  layers[599].solo = true;
  compare(layers);
});

test('large mutable stacks match the reference after edits, solo and broken links', () => {
  for (const depth of [0, 1, 4, 24]) {
    const layers = stack(320, depth);
    compare(layers);
    layers.at(-1).solo = true;
    layers.at(-1).visible = false;
    layers[3].parentId = layers[3].id;
    layers[4].parentId = 'missing';
    compare(layers);
    layers[6].solo = true;
    layers[7].type = 'camera';
    layers[7].solo = true;
    layers.at(-1).visible = true;
    layers.at(-1).opacity = 0;
    layers.at(-1).parentId = layers.at(-3).id;
    compare(layers);
    layers[6].solo = layers[7].solo = false;
    layers.push({ ...layers.at(-1), visible: false, opacity: 0.5 });
    compare(layers);
    layers.reverse();
    compare(layers);
  }
});

// Opt in to timing. Avoid flaky speed thresholds in the test suite.
if (process.env.BENCH_LAYERS === '1') {
  function pass(api, layers) {
    let sum = 0;
    for (const layer of layers) {
      if (api.isLayerEffectivelyVisible(layer, layers)) {
        sum += api.getLayerEffectiveOpacity(layer, layers, 1, layer.opacity);
      }
    }
    return sum;
  }
  for (const [count, depth, layout = 'end'] of [
    [300, 0], [320, 1], [600, 1, 'distributed'], [600, 4], [320, 32], [320, 32, 'start']
  ]) {
    const layers = layout === 'distributed' ? groupedStack() : stack(count, depth);
    if (layout === 'start') layers.reverse();
    const times = [[], []];
    const repeats = depth >= 32 ? 2 : depth >= 4 ? 4 : 25;
    const expected = pass(reference, layers);
    for (let round = 0; round < 16; round++) {
      for (const index of round % 2 ? [1, 0] : [0, 1]) {
        const api = index ? current : reference;
        const start = performance.now();
        let result;
        for (let n = 0; n < repeats; n++) result = pass(api, layers);
        const ms = (performance.now() - start) / repeats;
        assert.equal(result, expected);
        if (round >= 5) times[index].push(ms);
      }
    }
    console.log({ count, depth, layout, medianMs: times.map(t => t.sort((a,b) => a-b)[5]) });
  }
}
