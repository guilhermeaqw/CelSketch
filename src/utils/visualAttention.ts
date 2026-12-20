import type { DrawingLayer, Stroke } from '../types/harmony';

export const attentionLabel = 'Mapa de calor de atenção visual';

export function attentionSize(width: number, height: number) {
  const scale = Math.min(1, 384 / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale
  };
}

// Compare each pixel with its immediate neighbors and a wider surround.
// Composite transparent pixels over white so hidden RGB cannot attract attention.
export function attentionPixels(input: Uint8ClampedArray, width: number, height: number) {
  const count = width * height;
  const light = new Float32Array(count);
  const redGreen = new Float32Array(count);
  const blueYellow = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const alpha = input[p + 3] / 255;
    const r = input[p], g = input[p + 1], b = input[p + 2];
    light[i] = 255 + alpha * (.213 * r + .715 * g + .072 * b - 255);
    redGreen[i] = alpha * (r - g);
    blueYellow[i] = alpha * (b - (r + g) / 2);
  }

  const radius = Math.max(2, Math.round(Math.max(width, height) / 32));
  const scores = new Float32Array(count);
  const steps = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];
  const clamp = (v: number, size: number) => Math.max(0, Math.min(size - 1, v));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let surround = 0, color = 0, detail = 0;
      for (const [dx, dy] of steps) {
        const near = clamp(y + dy, height) * width + clamp(x + dx, width);
        const far = clamp(y + dy * radius, height) * width + clamp(x + dx * radius, width);
        surround += light[far];
        color += Math.abs(redGreen[i] - redGreen[far]) + Math.abs(blueYellow[i] - blueYellow[far]);
        detail += Math.abs(light[i] - light[near]);
      }
      scores[i] = .45 * Math.abs(light[i] - surround / 8) + .2 * color / 8 + .35 * detail / 8;
    }
  }

  // Separable triangular smoothing groups fine edges into regions.
  const spread = Math.max(1, Math.floor(radius / 2));
  function smooth(values: Float32Array, vertical: boolean) {
    const result = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const x = i % width, y = Math.floor(i / width);
      let sum = 0;
      for (let d = -spread; d <= spread; d++) {
        const j = vertical ? clamp(y + d, height) * width + x : y * width + clamp(x + d, width);
        sum += values[j] * (spread + 1 - Math.abs(d));
      }
      result[i] = sum / ((spread + 1) ** 2);
    }
    return result;
  }
  const heat = smooth(smooth(scores, false), true);
  let peak = 4; // Avoid amplifying rounding noise in nearly uniform frames.
  for (const value of heat) peak = Math.max(peak, value);
  const output = new Uint8ClampedArray(count * 4);
  const palette = [[24, 38, 164], [0, 196, 255], [255, 231, 40], [255, 32, 0]];
  for (let i = 0; i < count; i++) {
    const t = Math.sqrt(heat[i] / peak) * 3;
    const stop = Math.min(2, Math.floor(t));
    for (let c = 0; c < 3; c++) {
      const start = palette[stop][c];
      output[i * 4 + c] = start + (palette[stop + 1][c] - start) * (t - stop);
    }
    output[i * 4 + 3] = 90 + 50 * t;
  }
  return output;
}

export function attentionLayer(id: string, imageDataUrl: string, frame: number,
  width: number, height: number, solo: boolean): DrawingLayer {
  const image: Stroke = {
    id: 'st-' + id, tool: 'image', artLayer: 'LA', swatchId: 'sw-black',
    color: '#ffffff', size: 1, opacity: 1, smoothing: 0, points: [{ x: 0, y: 0 }],
    imageDataUrl, imageX: 0, imageY: 0, imageW: width, imageH: height
  };
  return {
    id, name: attentionLabel, type: 'drawing', visible: true, locked: false, solo,
    holdFrames: false, frames: { [frame]: [image] }, opacity: .8,
    tagColor: '#f97316', nodeX: 120, nodeY: 110
  };
}
