const { test } = require('node:test');
const assert = require('node:assert/strict');
const { attentionPixels, attentionSize, attentionLayer } = require('../src/utils/visualAttention.ts');
const { getEffectiveFrameStrokes } = require('../src/utils/frameIndex.ts');

test('limita a amostra, preserva proporções e não amplia imagens pequenas', () => {
  assert.deepEqual(attentionSize(7680, 4320), { width: 384, height: 216, scale: .05 });
  assert.deepEqual(attentionSize(13, 7), { width: 13, height: 7, scale: 1 });
  assert.equal(attentionSize(1, 10000).width, 1);
});

test('áreas uniformes ficam frias e RGB invisível não gera um foco', () => {
  const hidden = new Uint8ClampedArray([255, 0, 0, 0, 0, 255, 0, 0]);
  const heat = attentionPixels(hidden, 2, 1);
  assert.deepEqual(heat, attentionPixels(new Uint8ClampedArray(8).fill(255), 2, 1));
  assert.ok(heat[2] > heat[0]);
});

for (const [name, rgb] of [
  ['contraste de luminância', [0, 0, 0]],
  ['cor com luminância semelhante ao cinza', [255, 103, 0]],
  ['detalhes finos', null]
]) {
  test(name + ' concentra calor sem modificar os pixels de origem', () => {
    const pixels = new Uint8ClampedArray(33 * 33 * 4);
    for (let y = 0; y < 33; y++) {
      for (let x = 0; x < 33; x++) {
        const focus = Math.abs(x - 16) <= 2 && Math.abs(y - 16) <= 2;
        const gray = (x + y) % 2 ? 255 : 0;
        const color = focus ? (rgb ?? [gray, gray, gray]) : [128, 128, 128];
        pixels.set([...color, 255], (y * 33 + x) * 4);
      }
    }
    const original = pixels.slice();
    const heat = attentionPixels(pixels, 33, 33);
    const center = (16 * 33 + 16) * 4;
    assert.ok(heat[center] > heat[0]);
    assert.ok(heat[center + 3] > heat[3]);
    assert.deepEqual(pixels, original);
  });
}

test('imagem cobre o quadro original e não se propaga na animação', () => {
  const layer = attentionLayer('map', 'data:image/png;base64,AA==', 5, 4096, 2048, false);
  assert.equal(layer.visible, true);
  assert.equal(layer.locked, false);
  assert.equal(getEffectiveFrameStrokes(layer, 4).length, 0);
  assert.equal(getEffectiveFrameStrokes(layer, 6).length, 0);
  const [image] = getEffectiveFrameStrokes(layer, 5);
  assert.equal(image.tool, 'image');
  assert.deepEqual([image.imageX, image.imageY, image.imageW, image.imageH], [0, 0, 4096, 2048]);
});
