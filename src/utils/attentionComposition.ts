// Pool small highlights into larger light and colour masses. Compare those
// masses with the whole work. A tiny bright logo should not carry the same
// visual weight as a lit subject surrounded by converging contours.
export function compositionField(
  light: Float32Array, rg: Float32Array, by: Float32Array, alpha: Float32Array,
  width: number, height: number, radius: number, detail: Float32Array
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
    illumination[i] = alpha[i] * Math.abs(d);
    colour[i] = alpha[i] * Math.hypot(rg[i] - r, by[i] - b);
  }

  // Votes along tangents favour convergence of different directions.
  // Two parallel edges alone mostly cancel in the doubled-angle sum.
  const vx = new Float32Array(count), vy = new Float32Array(count);
  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const i = y * width + x;
      // Combine nearby gradient directions before extending a contour.
      // This keeps stair-stepped diagonals from voting as unrelated edges.
      if (x < 3 || y < 3 || x+3 >= width || y+3 >= height) continue;
      let xx = 0, xy = 0, yy = 0;
      for (let row = i-2*width; row <= i+2*width; row += width) {
        for (let j=row-2; j<=row+2; j++) {
          if (Math.min(alpha[j-1],alpha[j+1],alpha[j-width],alpha[j+width]) < .8) continue;
          const dx = light[j+1]-light[j-1], dy = light[j+width]-light[j-width];
          xx += dx*dx;
          xy += dx*dy;
          yy += dy*dy;
        }
      }
      const energy = xx+yy;
      if (energy < 1600) continue;
      const coherence = Math.hypot(xx-yy,2*xy)/energy;
      if (coherence < .45) continue;
      const angle = .5 * Math.atan2(2*xy,xx-yy);
      const u = -Math.sin(angle), v = Math.cos(angle);
      const weight = coherence * Math.min(1, Math.sqrt(energy)/240);
      for (const direction of [-1, 1]) {
        for (let d = radius; d <= radius * 8; d += 4) {
          const a = Math.round(x + direction * d * u), c = Math.round(y + direction * d * v);
          if (a < 0 || c < 0 || a >= width || c >= height) break;
          const j = c * width + a;
          const vote = weight / (1 + d / (4 * radius));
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
  const supportArea = pooled(alpha);
  for (let i = 0; i < count; i++) {
    const coverage = Math.max(.25, supportArea[i]);
    lighting[i] /= coverage;
    chroma[i] /= coverage;
  }
  // Compare each region with its wider neighbourhood. A repetitive
  // texture has high detail everywhere but little local distinctiveness.
  const surround = 3 * radius;
  const nearby = blur(detail, surround);
  const coverage = blur(alpha, surround);
  const backgroundLight = blur(illumination, surround);
  const backgroundColour = blur(colour, surround);
  const crossing = pooled(lines), horizontal = pooled(vx), diagonal = pooled(vy);
  for (let i = 0; i < count; i++) {
    const junction = Math.max(0, crossing[i] - Math.hypot(horizontal[i], diagonal[i]));
    const area = Math.max(.25, coverage[i]);
    const value = Math.max(0, lighting[i] - backgroundLight[i] / area);
    const hue = Math.max(0, chroma[i] - backgroundColour[i] / area);
    const isolation = Math.max(0, detail[i] - nearby[i] / area);
    // A convergence can reinforce a subject but should not light up empty
    // space. Preserve secondary regions, including competing distractions.
    const subject = value * .42 + hue * .32 + isolation * .65;
    const support = Math.min(1, (subject + detail[i]) / 24);
    lines[i] = alpha[i] * (subject + .03 * lighting[i] + .04 * chroma[i] +
      support * 20 * Math.log1p(junction));
  }
  return lines;
}
