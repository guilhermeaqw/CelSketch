// Flat fills often span whole scanlines. Compare all four bytes so a run
// never borrows another pixel's alpha. Channel math stays in the byte view.
export function thresholdBloom(d: Uint8ClampedArray, thresh: number): boolean {
  const pixels = new Uint32Array(d.buffer, d.byteOffset, d.length / 4);
  const invSpan = 1 / Math.max(1, 255 - thresh);
  let hasHighlights = false;
  for (let p = 0; p < pixels.length;) {
    // On textured inputs amortize the run check over a block of pixels.
    const rgba = pixels[p];
    let end = p + 1;
    while (end < pixels.length && pixels[end] === rgba) end++;
    const repeat = end > p + 1;
    if (!repeat) end = Math.min(p + 32, pixels.length);
    const stop = repeat ? p + 1 : end;
    for (let k = p; k < stop; k++) {
      const i = k * 4;
      if (d[i + 3] === 0) continue;
      const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      if (lum <= thresh) {
        pixels[k] = 0;
      } else {
        hasHighlights = true;
        const factor = Math.min(1, (lum - thresh) * invSpan);
        d[i] = Math.round(d[i] * factor);
        d[i + 1] = Math.round(d[i + 1] * factor);
        d[i + 2] = Math.round(d[i + 2] * factor);
      }
    }
    if (repeat) pixels.fill(pixels[p], p + 1, end);
    p = end;
  }
  return hasHighlights;
}
