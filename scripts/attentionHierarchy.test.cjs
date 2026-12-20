const { test } = require('node:test');
const assert = require('node:assert/strict');
const { attentionPixels } = require('../src/utils/visualAttention.ts');

const width = 96, height = 64;
const gray = value => [value, value, value, 255];

function heatMap(pixel) {
  const input = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      input.set(pixel(x, y), (y * width + x) * 4);
    }
  }
  const heat = attentionPixels(input, width, height);
  assert.ok(heat instanceof Uint8ClampedArray);
  assert.equal(heat.length, input.length);

  // O amarelo também pode saturar R. Medimos quanto o vermelho domina.
  return function peakRed(left, top, right, bottom) {
    let peak = -255;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        peak = Math.max(peak, heat[i] - Math.max(heat[i + 1], heat[i + 2]));
      }
    }
    return peak;
  };
}

const hot = 50;

for (const [name, margin] of [
  ['barras brancas externas', () => gray(255)],
  ['margens transparentes', (x, y) => (x + y) % 2 ? [255, 0, 0, 0] : [0, 255, 0, 0]]
]) {
  test(name + ' ficam sem pontos quentes, inclusive na transição', () => {
    const peak = heatMap((x, y) => {
      if (y < 8 || y >= 56) return margin(x, y);
      if (x >= 44 && x < 52 && y >= 28 && y < 36) return gray(160);
      return gray(32);
    });
    assert.ok(peak(40, 24, 56, 40) > hot);
    assert.ok(peak(0, 0, width, 10) < hot);
    assert.ok(peak(0, 54, width, height) < hot);
  });
}

test('foco interno forte supera o fraco de mesmo tamanho', () => {
  const peak = heatMap((x, y) => {
    if (y >= 28 && y < 36) {
      if (x >= 20 && x < 28) return gray(0);
      if (x >= 68 && x < 76) return gray(104);
    }
    return gray(128);
  });
  const strong = peak(16, 24, 32, 40);
  assert.ok(strong > hot);
  assert.ok(strong > peak(64, 24, 80, 40));
});

test('foco real encostado na borda permanece quente', () => {
  const peak = heatMap((x, y) =>
    x < 6 && y >= 28 && y < 36 ? gray(0) : gray(180));
  assert.ok(peak(0, 24, 8, 40) > hot);
  assert.ok(peak(40, 24, 56, 40) < hot);
});

test('variações de baixa amplitude não geram pontos quentes', () => {
  const peak = heatMap((x, y) => gray(128 + (x + y) % 2));
  assert.ok(peak(0, 0, width, height) < hot);
});
