const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { buildSync } = require('esbuild');

const code = buildSync({
  entryPoints: [require.resolve('../src/utils/adjustmentStack.ts')],
  bundle: true, write: false, format: 'iife', globalName: 'stack'
}).outputFiles[0].text;

function render(patch = {}, state = {}) {
  const fills = [], copies = [], masks = [];
  function surface() {
    const canvas = { width: 3840, height: 2160, addEventListener() {} };
    const saved = [];
    const ctx = {
      canvas, globalAlpha: 1, filter: 'none', globalCompositeOperation: 'source-over',
      save() { saved.push({ ...this }); },
      restore() { Object.assign(this, saved.pop()); },
      clearRect() {}, setTransform() {},
      getTransform: () => ({ isIdentity: true }),
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() { fills.push([canvas, this.globalCompositeOperation]); },
      drawImage(source) { copies.push([source, canvas]); }
    };
    canvas.getContext = type => type === '2d' ? ctx : null;
    return canvas;
  }
  const stack = runInNewContext(code + '\nstack', { document: { createElement: surface } });
  const target = surface();
  const postProcess = { enabled: true, vignette: 25 };
  const layer = { id: 'post', adjustment: true, opacity: 1, postProcess, ...patch };
  const lower = { id: 'art', opacity: 0.4, type: 'drawing', maskLayerId: 'mask' };
  const mask = { id: 'mask', type: 'drawing' };
  stack.applyAdjustment(Object.assign(target.getContext('2d'), state), layer,
    [layer, lower, mask], 1, (_, source) => masks.push(source.id), 1, '#fff');
  return { target, fills, copies, masks };
}

test('full vignette paints after paper without copying the masked artwork', () => {
  const { target, fills, copies } = render();
  assert.deepEqual(fills, [[target, 'destination-over'], [target, 'source-atop']]);
  assert.equal(copies.length, 0);
});

test('adjustments that need the original pixels keep the intermediate canvas', () => {
  for (const [patch, state] of [
    [{ opacity: 0.5 }], [{ clippingMask: true }], [{ maskLayerId: 'mask' }],
    [{ effects: { blur: 2 } }], [{ parentId: 'art' }],
    [{ postProcess: { enabled: true, vignette: 25, motionBlur: 4 } }],
    [{}, { getTransform: () => ({ isIdentity: false }) }],
    [{}, { filter: 'blur(2px)' }], [{}, { globalAlpha: 0.8 }]
  ]) {
    const { target, copies, masks } = render(patch, state);
    assert.equal(copies[0][0], target);
    assert.notEqual(copies[0][1], target);
    assert.equal(copies.at(-1)[1], target);
    if (patch.maskLayerId) assert.deepEqual(masks, ['mask']);
  }
});
