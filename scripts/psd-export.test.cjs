const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readPsd, initializeCanvas } = require('ag-psd');
const {
  assemblePsdChildren, cropToAlpha, isolatedLayerStack, psdBlendMode, solidPixels, writePsdBytes
} = require('../src/utils/psdDocument.ts');

// ag-psd needs a canvas factory outside the browser; imageData paths only
// ever ask it for blank ImageData.
initializeCanvas((width, height) => ({
  width, height,
  getContext: () => ({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })
  })
}));

const layer = (id, name, extra = {}) => ({
  id, name, type: 'drawing', visible: true, locked: false, solo: false,
  opacity: 1, tagColor: '#000', frames: {}, nodeX: 0, nodeY: 0, ...extra
});

function rectPixels(width, height, x, y, w, h, rgba) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) data.set(rgba, (row * width + col) * 4);
  }
  return { data, width, height };
}

test('blend modes map to Photoshop names with normal fallback', () => {
  assert.equal(psdBlendMode('source-over'), 'normal');
  assert.equal(psdBlendMode('multiply'), 'multiply');
  assert.equal(psdBlendMode('color-dodge'), 'color dodge');
  assert.equal(psdBlendMode('hard-light'), 'hard light');
  assert.equal(psdBlendMode('destination-out'), 'normal');
  assert.equal(psdBlendMode(undefined), 'normal');
});

test('cropToAlpha trims transparent borders and detects empty layers', () => {
  const sparse = rectPixels(100, 80, 10, 20, 5, 3, [255, 0, 0, 255]);
  const cropped = cropToAlpha(sparse);
  assert.equal(cropped.left, 10);
  assert.equal(cropped.top, 20);
  assert.equal(cropped.pixels.width, 5);
  assert.equal(cropped.pixels.height, 3);
  assert.deepEqual([...cropped.pixels.data.slice(0, 4)], [255, 0, 0, 255]);

  const full = rectPixels(4, 4, 0, 0, 4, 4, [0, 0, 0, 255]);
  assert.equal(cropToAlpha(full).pixels, full, 'full-bleed layer is not copied');
  assert.equal(cropToAlpha(rectPixels(4, 4, 0, 0, 0, 0, [0, 0, 0, 0])), null);
});

test('solidPixels parses the background colors the PNG export produces', () => {
  assert.deepEqual([...solidPixels(2, 1, '#ffffff').data], [255, 255, 255, 255, 255, 255, 255, 255]);
  assert.deepEqual([...solidPixels(1, 1, 'rgba(255,255,255,0.5)').data], [255, 255, 255, 128]);
  assert.deepEqual([...solidPixels(1, 1, '#f00').data], [255, 0, 0, 255]);
  assert.equal(solidPixels(1, 1, 'transparent'), null);
});

test('isolatedLayerStack paints only the target at full opacity', () => {
  const layers = [
    layer('top', 'Topo', { solo: true }),
    layer('clip', 'Clip', { parentId: 'folder', clippingMask: true, opacity: 0.4 }),
    layer('folder', 'Pasta', { type: 'folder', visible: false, opacity: 0.5 }),
    layer('base', 'Base')
  ];
  const stack = isolatedLayerStack(layers, 'clip');
  const byId = Object.fromEntries(stack.map(l => [l.id, l]));
  assert.equal(byId.clip.visible, true);
  assert.equal(byId.clip.opacity, 1, 'PSD layer opacity carries it, pixels stay full');
  assert.equal(byId.clip.clippingMask, false, 'PSD clipping flag carries it');
  assert.equal(byId.folder.visible, true, 'ancestor folder must not hide the target');
  assert.equal(byId.folder.opacity, 1, 'PSD group opacity carries it');
  assert.equal(byId.top.visible, false);
  assert.equal(byId.base.visible, false);
  assert.ok(stack.every(l => !l.solo));
  assert.equal(layers[1].opacity, 0.4, 'document layers are not mutated');
});

test('PSD round-trip preserves layers, groups, opacity, blend and visibility', async () => {
  const width = 120, height = 90;
  // Document order is top-to-bottom, like the CelSketch stack.
  const layers = [
    layer('cam', 'Camera', { type: 'camera' }),
    layer('top', 'Luz', { blendMode: 'color-dodge' }),
    layer('adj', 'Ajuste', { adjustment: true }),
    layer('clip', 'Sombra', { parentId: 'folder', clippingMask: true, visible: false }),
    layer('empty', 'Vazia', { parentId: 'folder' }),
    layer('base', 'Base', { parentId: 'folder', opacity: 0.8, blendMode: 'multiply' }),
    layer('folder', 'Personagem', { type: 'folder', opacity: 0.5, collapsed: true })
  ];
  const rendered = new Map([
    ['top', cropToAlpha(rectPixels(width, height, 0, 0, width, height, [0, 255, 0, 255]))],
    ['clip', cropToAlpha(rectPixels(width, height, 5, 5, 10, 10, [0, 0, 255, 128]))],
    ['empty', null],
    ['base', cropToAlpha(rectPixels(width, height, 10, 20, 30, 15, [255, 0, 0, 255]))]
  ]);
  const { children, layerCount, skippedAdjustments } = assemblePsdChildren(
    layers, 1, rendered, { name: 'Fundo', imageData: solidPixels(width, height, '#ffffff') }
  );
  assert.equal(layerCount, 4);
  assert.equal(skippedAdjustments, 1);

  const bytes = await writePsdBytes({
    width, height, children, dpi: 300,
    composite: solidPixels(width, height, 'rgba(255,255,255,1)')
  });
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), '8BPS');

  const back = readPsd(bytes, { useImageData: true });
  assert.equal(back.width, width);
  assert.equal(back.height, height);
  assert.equal(back.imageResources.resolutionInfo.horizontalResolution, 300);
  assert.equal(back.imageData.width, width, 'composite preview is present');

  // PSD children are bottom-to-top.
  assert.deepEqual(back.children.map(c => c.name), ['Fundo', 'Personagem', 'Luz']);
  const group = back.children[1];
  assert.ok(Math.abs(group.opacity - 0.5) < 0.01);
  assert.deepEqual(group.children.map(c => c.name), ['Base', 'Vazia', 'Sombra']);

  const [base, empty, clip] = group.children;
  assert.ok(Math.abs(base.opacity - 0.8) < 0.01);
  assert.equal(base.blendMode, 'multiply');
  assert.deepEqual([base.left, base.top, base.right, base.bottom], [10, 20, 40, 35]);
  assert.deepEqual([...base.imageData.data.slice(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([empty.left, empty.top, empty.right, empty.bottom], [0, 0, 0, 0]);
  assert.equal(clip.hidden, true);
  assert.equal(clip.clipping, true);
  assert.equal(back.children[2].blendMode, 'color dodge');
  assert.equal(back.children[0].imageData.width, width, 'Fundo stays a full layer');
});
