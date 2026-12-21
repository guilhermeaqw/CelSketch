import { compositionField } from './attentionComposition.ts';

export const attentionLabel = 'Mapa de calor de atenção visual';

export function attentionSize(width: number, height: number, limit = 384) {
  const scale = Math.min(1, limit / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale
  };
}

// Compare both sides of a feature at several scales. A single boundary
// has strong contrast on one side only. A compact highlight, texture
// or junction differs from its surroundings along several directions.
export function attentionField(input: Uint8ClampedArray, width: number, height: number) {
  const count = width * height;
  const alpha = new Float32Array(count);
  const light = new Float32Array(count);
  const redGreen = new Float32Array(count);
  const blueYellow = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    alpha[i] = input[p + 3] / 255;
    const r = input[p], g = input[p + 1], b = input[p + 2];
    light[i] = .213 * r + .715 * g + .072 * b;
    redGreen[i] = r - g;
    blueYellow[i] = b - (r + g) / 2;
  }

  // A pair of neutral, flat bands can be baked into an opaque image.
  // Only treat them as paper if a broad, abrupt transition separates
  // them from the art. Keep isolated details touching an edge.
  function margin(vertical: boolean, reverse: boolean) {
    const length = vertical ? height : width, span = vertical ? width : height;
    for (let d = 0; d < length / 3; d++) {
      let different = 0;
      for (let k = 0; k < span; k++) {
        const a = reverse ? length - d - 1 : d;
        const i = vertical ? a * width + k : k * width + a;
        if (alpha[i] > .05 && light[i] < 249) different++;
      }
      if (different) return different > span * .6 ? d : 0;
    }
    return 0;
  }
  for (const vertical of [true, false]) {
    const start = margin(vertical, false), end = margin(vertical, true);
    if (start < 2 || end < 2) continue;
    for (let i = 0; i < count; i++) {
      const p = vertical ? Math.floor(i / width) : i % width;
      if (p < start || p >= (vertical ? height : width) - end) alpha[i] = 0;
    }
  }
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let i = 0; i < count; i++) {
    if (alpha[i] < .1) continue;
    const x = i % width, y = Math.floor(i / width);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const radius = Math.max(2, Math.round(Math.max(x1-x0+1, y1-y0+1) / 32));
  const scores = new Float32Array(count);
  const axes = [[1, 0], [0, 1], [1, 1], [1, -1]];
  const clamp = (v: number, size: number) => Math.max(0, Math.min(size - 1, v));
  function delta(i: number, j: number) {
    const opacity = alpha[j];
    return opacity * (.68 * Math.abs(light[i] - light[j]) +
      .16 * (Math.abs(redGreen[i] - redGreen[j]) + Math.abs(blueYellow[i] - blueYellow[j])));
  }
  function contrast(x: number, y: number, i: number, distance: number) {
    let total = 0, strongest = 0;
    for (const [dx, dy] of axes) {
      const u = x + dx * distance, v = y + dy * distance;
      const a = clamp(v, height) * width + clamp(u, width);
      const b = clamp(y - dy * distance, height) * width + clamp(x - dx * distance, width);
      const left = delta(i, a), right = delta(i, b);
      const paired = .97 * Math.min(left, right) + .03 * Math.max(left, right);
      total += paired;
      strongest = Math.max(strongest, paired);
    }
    return (total - .55 * strongest) / 3.45;
  }
  const medium = Math.max(2, Math.round(radius * .55));
  const wide = Math.max(4, Math.round(radius * 1.75));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!alpha[i]) continue;
      scores[i] = alpha[i] * (.16 * contrast(x, y, i, 1) +
        .36 * contrast(x, y, i, medium) + .48 * contrast(x, y, i, wide));
    }
  }

  // Separable triangular smoothing groups fine edges into regions.
  const spread = Math.max(1, Math.floor(radius / 3));
  function smooth(values: Float32Array, vertical: boolean, extent = spread) {
    const result = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const x = i % width, y = Math.floor(i / width);
      let sum = 0;
      for (let d = -extent; d <= extent; d++) {
        const j = vertical ? clamp(y + d, height) * width + x : y * width + clamp(x + d, width);
        sum += values[j] * (extent + 1 - Math.abs(d));
      }
      result[i] = sum / ((extent + 1) ** 2);
    }
    return result;
  }
  const heat = smooth(smooth(scores, false), true);
  // Give clusters of detail more weight than isolated edge pixels. Keep
  // a fine component so the hottest point stays on the actual feature.
  const extent = Math.max(2, Math.round(radius * 1.12));
  const field = smooth(smooth(heat, false, extent), true, extent);
  const scene = compositionField(light, redGreen, blueYellow, alpha, width, height, radius, field);
  // Normalise against both peak and scene density. A busy field with no
  // dominant region should not be forced to white by its strongest pixel.
  let peak = 0, total = 0, area = 0;
  for (let i = 0; i < count; i++) {
    const local = Math.min(heat[i], field[i] * 2 + 6);
    const score = alpha[i] * (.15 * local + .24 * field[i] + scene[i]);
    heat[i] = score;
    peak = Math.max(peak, score);
    total += score;
    area += alpha[i];
  }
  const ceiling = Math.max(19, peak, 2.15 * total / Math.max(1, area));
  for (let i = 0; i < count; i++) heat[i] = (heat[i] / ceiling) ** .92;
  return heat;
}

export function attentionPixels(input: Uint8ClampedArray, width: number, height: number) {
  const heat = attentionField(input, width, height);
  const count = width * height;
  const output = new Uint8ClampedArray(count * 4);
  const palette = [[11, 21, 86], [0, 196, 255], [255, 231, 40], [255, 32, 0]];
  for (let i = 0; i < count; i++) {
    const t = heat[i] * 3;
    const stop = Math.min(2, Math.floor(t));
    for (let c = 0; c < 3; c++) {
      const start = palette[stop][c];
      output[i * 4 + c] = start + (palette[stop + 1][c] - start) * (t - stop);
    }
    output[i * 4 + 3] = input[i * 4 + 3] ? 255 : 0;
  }
  return output;
}
