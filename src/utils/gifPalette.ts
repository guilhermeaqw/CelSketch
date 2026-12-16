export function mapFrameToPalette(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  palette: number[][],
  ditherStrength: number,
  transparentIndex: number,
  unchangedMask: Uint8Array | null,
  renderedOut: Uint8ClampedArray
): Uint8Array {
  const totalPixels = w * h;
  const out = new Uint8Array(totalPixels);
  const lut = new Int16Array(65536);
  lut.fill(-1);
  const palLen = palette.length;

  const findNearest = (r: number, g: number, b: number): number => {
    const key = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
    const cached = lut[key];
    if (cached !== -1) return cached;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < palLen; i++) {
      if (i === transparentIndex) continue;
      const c = palette[i];
      const dr = r - c[0];
      const dg = g - c[1];
      const db = b - c[2];
      // Perceptual weighted RGB distance keeps skin tones, warm highlights & soft shading far cleaner!
      const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
        if (dist === 0) break;
      }
    }
    lut[key] = bestIdx;
    return bestIdx;
  };

  if (ditherStrength <= 0) {
    for (let i = 0; i < totalPixels; i++) {
      if (unchangedMask && unchangedMask[i]) {
        out[i] = transparentIndex;
        continue;
      }
      const p = i * 4;
      const idx = findNearest(rgba[p], rgba[p + 1], rgba[p + 2]);
      out[i] = idx;
      const c = palette[idx];
      renderedOut[p] = c[0];
      renderedOut[p + 1] = c[1];
      renderedOut[p + 2] = c[2];
      renderedOut[p + 3] = 255;
    }
    return out;
  }

  // Serpentine Floyd-Steinberg error diffusion with flat-color exact-match guard (zero speckles on white/flat fills!)
  let errCurr = new Float32Array((w + 2) * 3);
  let errNext = new Float32Array((w + 2) * 3);
  const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
  const clampErr = (v: number) => (v < -48 ? -48 : v > 48 ? 48 : v);

  for (let y = 0; y < h; y++) {
    const leftToRight = (y & 1) === 0;
    const xStart = leftToRight ? 0 : w - 1;
    const xEnd = leftToRight ? w : -1;
    const xStep = leftToRight ? 1 : -1;
    const rowOff = y * w;

    for (let x = xStart; x !== xEnd; x += xStep) {
      const i = rowOff + x;
      if (unchangedMask && unchangedMask[i]) {
        out[i] = transparentIndex;
        continue;
      }
      const p = i * 4;
      const eOff = (x + 1) * 3;
      const origR = rgba[p];
      const origG = rgba[p + 1];
      const origB = rgba[p + 2];

      const r = clampByte(origR + errCurr[eOff]);
      const g = clampByte(origG + errCurr[eOff + 1]);
      const b = clampByte(origB + errCurr[eOff + 2]);

      const idx = findNearest(r, g, b);
      out[i] = idx;
      const c = palette[idx];
      renderedOut[p] = c[0];
      renderedOut[p + 1] = c[1];
      renderedOut[p + 2] = c[2];
      renderedOut[p + 3] = 255;

      // Skip error diffusion if original pixel already matches a palette color tightly (keeps flat cel colors 100% clean)
      const oDr = origR - c[0];
      const oDg = origG - c[1];
      const oDb = origB - c[2];
      if (oDr * oDr + oDg * oDg + oDb * oDb <= 6) continue;

      const dr = clampErr((r - c[0]) * ditherStrength);
      const dg = clampErr((g - c[1]) * ditherStrength);
      const db = clampErr((b - c[2]) * ditherStrength);

      const aheadOff = (x + 1 + xStep) * 3;
      const backOff = (x + 1 - xStep) * 3;

      // 7/16 ahead on current row
      errCurr[aheadOff] += dr * 0.4375;
      errCurr[aheadOff + 1] += dg * 0.4375;
      errCurr[aheadOff + 2] += db * 0.4375;

      // 3/16 down-back, 5/16 down, 1/16 down-ahead on next row
      errNext[backOff] += dr * 0.1875;
      errNext[backOff + 1] += dg * 0.1875;
      errNext[backOff + 2] += db * 0.1875;

      errNext[eOff] += dr * 0.3125;
      errNext[eOff + 1] += dg * 0.3125;
      errNext[eOff + 2] += db * 0.3125;

      errNext[aheadOff] += dr * 0.0625;
      errNext[aheadOff + 1] += dg * 0.0625;
      errNext[aheadOff + 2] += db * 0.0625;
    }

    const tmp = errCurr;
    errCurr = errNext;
    errNext = tmp;
    errNext.fill(0);
  }

  return out;
}
