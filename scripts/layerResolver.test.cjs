const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isLayerEffectivelyVisible, getLayerEffectiveOpacity } = require('../src/utils/layerResolver.ts');

function nested(depth) {
  const drawing = { id: 'drawing', type: 'drawing', visible: true, opacity: 0.8, parentId: 'g0' };
  const folders = Array.from({ length: depth }, (_, i) => ({
    id: 'g' + i, type: 'folder', visible: true, opacity: 1,
    parentId: i + 1 < depth ? 'g' + (i + 1) : null
  }));
  return [drawing, ...folders];
}

test('visibility respects the outermost folder beyond 16 levels', () => {
  const layers = nested(17);
  assert.equal(isLayerEffectivelyVisible(layers[0], layers), true);
  layers.at(-1).visible = false;
  assert.equal(isLayerEffectivelyVisible(layers[0], layers), false);
});

test('opacity combines inner and outer folders beyond 16 levels', () => {
  const layers = nested(32);
  layers[1].opacity = 0.5;
  layers.at(-1).opacity = 0.5;
  assert.equal(getLayerEffectiveOpacity(layers[0], layers, 1), 0.2);
  layers.at(-1).opacity = 0;
  assert.equal(getLayerEffectiveOpacity(layers[0], layers, 1), 0);
});

test('cyclic folder references apply each opacity only once', () => {
  const layers = nested(2);
  layers[2].parentId = layers[1].id;
  layers[1].opacity = layers[2].opacity = 0.5;
  assert.equal(getLayerEffectiveOpacity(layers[0], layers, 1), 0.2);
  assert.equal(isLayerEffectivelyVisible(layers[0], layers), true);
});
