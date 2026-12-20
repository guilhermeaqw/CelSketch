// Pool small highlights into larger light and colour masses. Compare those
// masses with the whole work. A tiny bright logo should not carry the same
// visual weight as a lit subject surrounded by converging contours.
export function compositionField(
  light: Float32Array, rg: Float32Array, by: Float32Array, alpha: Float32Array,
  width: number, height: number, radius: number
) {
  const count = light.length;
  let area = 0, l = 0, r = 0, b = 0;
  const illumination = new Float32Array(count);
  const colour = new Float32Array(count);
  const lines = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    area += alpha[i];
    l += light[i] * alpha[i];
    r += rg[i] * alpha[i];
    b += by[i] * alpha[i];
  }
  if (!area) return lines;
  l /= area; r /= area; b /= area;
  for (let i = 0; i < count; i++) {
    const d = light[i] - l;
    illumination[i] = alpha[i] * Math.max(d, -.42 * d);
    colour[i] = alpha[i] * Math.hypot(rg[i] - r, by[i] - b);
  }

  // Votes along tangents favour convergence of different directions.
  // Two parallel edges alone mostly cancel in the doubled-angle sum.
  const vx = new Float32Array(count), vy = new Float32Array(count);
  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const i = y * width + x;
      if (Math.min(alpha[i-1], alpha[i+1], alpha[i-width], alpha[i+width]) < .8) continue;
      const dx = light[i+1] - light[i-1], dy = light[i+width] - light[i-width];
      const length = Math.hypot(dx, dy);
      if (length < 18) continue;
      const u = -dy / length, v = dx / length;
      const weight = Math.min(1, length / 64);
      for (const direction of [-1, 1]) {
        for (let d = 2; d <= radius * 5; d += 3) {
          const a = Math.round(x + direction * d * u), c = Math.round(y + direction * d * v);
          if (a < 0 || c < 0 || a >= width || c >= height) break;
          const j = c * width + a;
          const vote = weight / (1 + d / (2 * radius));
          lines[j] += vote;
          vx[j] += vote * (u*u - v*v);
          vy[j] += vote * 2*u*v;
        }
      }
    }
  }
  const blur = (values: Float32Array, size: number) => {
    // Running box sums, zero outside the artwork.
    const temp = new Float32Array(count), result = new Float32Array(count);
    const span = size * 2 + 1;
    for (let y = 0; y < height; y++) {
      let sum = 0;
      for (let x = -size; x < width; x++) {
        const i = y * width + x;
        if (x + size < width) sum += values[i + size];
        if (x > size) sum -= values[i - size - 1];
        if (x >= 0) temp[i] = sum / span;
      }
    }
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let y = -size; y < height; y++) {
        const i = y * width + x;
        if (y + size < height) sum += temp[i + size * width];
        if (y > size) sum -= temp[i - (size + 1) * width];
        if (y >= 0) result[i] = sum / span;
      }
    }
    return result;
  };
  const pooled = (values: Float32Array) => blur(blur(values, radius), radius);
  const lighting = pooled(illumination), chroma = pooled(colour);
  const mass = blur(lighting, 2 * radius);
  const crossing = pooled(lines), horizontal = pooled(vx), diagonal = pooled(vy);
  for (let i = 0; i < count; i++) {
    const junction = Math.max(0, crossing[i] - Math.hypot(horizontal[i], diagonal[i]));
    const strength = Math.min(1, (lighting[i] + chroma[i]) / 35);
    lines[i] = alpha[i] * (.27 * lighting[i] + .24 * mass[i] + .15 * chroma[i] +
      12 * strength * Math.log1p(junction));
  }
  return lines;
}
