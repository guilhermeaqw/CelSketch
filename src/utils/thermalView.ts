const palette = [
  [3, 2, 24], [22, 6, 76], [69, 5, 120], [135, 6, 149],
  [201, 21, 124], [246, 63, 65], [255, 133, 9], [255, 215, 30], [255, 255, 244]
];

// Keep the visual hierarchy at composition scale. Restore the drawing's
// values at display scale without counting its edges as additional foci.
export function renderThermal(image: ImageData, field: Float32Array, w: number, h: number) {
  const { width, height, data } = image;
  for (let y = 0; y < height; y++) {
    const v = Math.max(0, (y + .5) * h / height - .5);
    const row = Math.floor(v) * w, next = Math.min(row + w, (h - 1) * w);
    const fy = v % 1;
    for (let x = 0; x < width; x++) {
      const p = 4 * (y * width + x);
      if (!data[p + 3]) continue;
      const u = Math.max(0, (x + .5) * w / width - .5);
      const a = Math.floor(u), b = Math.min(a + 1, w - 1), fx = u - a;
      const top = field[row + a] * (1 - fx) + field[row + b] * fx;
      const bottom = field[next + a] * (1 - fx) + field[next + b] * fx;
      const focus = top * (1 - fy) + bottom * fy;
      const value = (.213 * data[p] + .715 * data[p + 1] + .072 * data[p + 2]) / 255;
      const t = Math.min(1, focus + .18 * value * (1 - focus)) * (palette.length - 1);
      const i = Math.min(palette.length - 2, Math.floor(t));
      for (let c = 0; c < 3; c++) {
        data[p + c] = palette[i][c] + (palette[i + 1][c] - palette[i][c]) * (t - i);
      }
      data[p + 3] = 255;
    }
  }
}
