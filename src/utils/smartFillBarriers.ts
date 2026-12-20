export { chamferMorphClose } from './smartFillChamfer';

export function buildBarrierMask(
  srcData: Uint8ClampedArray,
  bw: number,
  bh: number,
  tolerance: number,
  forceDarkLines = false
): { rawBarrier: Uint8Array; barrierCount: number; isOpaqueBg: boolean } {
  const localTotal = bw * bh;
  const rawBarrier = new Uint8Array(localTotal);
  let barrierCount = 0;

  if (forceDarkLines) {
    // Fallback mode for re-coloring inside an already-filled region: detect dark lineart strokes!
    const lumaMax = Math.min(200, Math.max(90, 145 + Math.round((tolerance - 32) * 0.4)));
    for (let i = 0; i < localTotal; i++) {
      const p = i * 4;
      if (srcData[p + 3] >= 70) {
        const luma = 0.299 * srcData[p] + 0.587 * srcData[p + 1] + 0.114 * srcData[p + 2];
        if (luma <= lumaMax) {
          rawBarrier[i] = 1;
          barrierCount++;
        }
      }
    }
    return { rawBarrier, barrierCount, isOpaqueBg: false };
  }

  // Detect whether reference has an opaque paper/background layer (sample corners + perimeter)
  let borderSamples = 0;
  let opaqueBorderSamples = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  const sampleBorder = (idx: number) => {
    borderSamples++;
    const p = idx * 4;
    if (srcData[p + 3] >= 230) {
      opaqueBorderSamples++;
      sumR += srcData[p];
      sumG += srcData[p + 1];
      sumB += srcData[p + 2];
    }
  };
  const stepX = Math.max(1, Math.floor(bw / 64));
  const stepY = Math.max(1, Math.floor(bh / 64));
  for (let x = 0; x < bw; x += stepX) {
    sampleBorder(x);
    sampleBorder((bh - 1) * bw + x);
  }
  for (let y = 0; y < bh; y += stepY) {
    sampleBorder(y * bw);
    sampleBorder(y * bw + (bw - 1));
  }

  const isOpaqueBg = borderSamples > 0 && opaqueBorderSamples / borderSamples >= 0.55;
  const bgR = opaqueBorderSamples > 0 ? Math.round(sumR / opaqueBorderSamples) : 255;
  const bgG = opaqueBorderSamples > 0 ? Math.round(sumG / opaqueBorderSamples) : 255;
  const bgB = opaqueBorderSamples > 0 ? Math.round(sumB / opaqueBorderSamples) : 255;

  // Transparent layers: generous low threshold (~32 alpha at default tolerance) so pencil/sketch lines ALWAYS register!
  const alphaThreshold = Math.max(16, Math.min(180, Math.round(28 + tolerance * 0.35)));
  const colorTol = Math.max(16, tolerance);

  for (let i = 0; i < localTotal; i++) {
    const p = i * 4;
    let isBar: boolean;
    if (isOpaqueBg) {
      isBar =
        srcData[p + 3] < 180 ||
        Math.abs(srcData[p] - bgR) > colorTol ||
        Math.abs(srcData[p + 1] - bgG) > colorTol ||
        Math.abs(srcData[p + 2] - bgB) > colorTol;
    } else {
      isBar = srcData[p + 3] >= alphaThreshold;
    }
    if (isBar) {
      rawBarrier[i] = 1;
      barrierCount++;
    }
  }
  return { rawBarrier, barrierCount, isOpaqueBg };
}

/**
 * Flood-fills the exterior "outside sea" on `closedBarrier`.
 * - In `fullFrameMode`: seeds from the 4 CORNERS (and nearby clear edge pixels if a corner is blocked),
 *   so portraits/busts touching the bottom or side canvas edge NEVER leak!
 * - In `lasso` mode: seeds from all `!inLasso` non-barrier pixels (never seeding from inside the lasso!).
 */
export function floodOutsideSea(
  closedBarrier: Uint8Array,
  inLasso: Uint8Array | null,
  bw: number,
  bh: number,
  fullFrameMode: boolean
): Uint8Array {
  const localTotal = bw * bh;
  const outside = new Uint8Array(localTotal);
  const stack: number[] = [];

  const seed = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= bw || y >= bh) return;
    const idx = y * bw + x;
    if (!outside[idx] && closedBarrier[idx] === 0) {
      outside[idx] = 1;
      stack.push(x, y);
    }
  };

  if (fullFrameMode) {
    // 4-Corner smart seeding: floods 100% of background around floating art AND seals busts/portraits touching bottom/side edges!
    const corners: Array<[number, number, number, number]> = [
      [0, 0, 1, 1],
      [bw - 1, 0, -1, 1],
      [0, bh - 1, 1, -1],
      [bw - 1, bh - 1, -1, -1]
    ];
    for (const [cx, cy, dx, dy] of corners) {
      let seeded = false;
      for (let d = 0; d <= 16 && !seeded; d++) {
        const px = cx + dx * d;
        const py = cy + dy * d;
        if (px >= 0 && px < bw && closedBarrier[cy * bw + px] === 0) {
          seed(px, cy);
          seeded = true;
        }
        if (!seeded && py >= 0 && py < bh && closedBarrier[py * bw + cx] === 0) {
          seed(cx, py);
          seeded = true;
        }
      }
    }
    // If ALL 4 corners were covered by art, fall back to seeding top edge clear pixels
    if (stack.length === 0) {
      for (let x = 0; x < bw; x++) seed(x, 0);
      for (let y = 0; y < bh; y++) {
        seed(0, y);
        seed(bw - 1, y);
      }
    }
  } else if (inLasso) {
    // Mark all !inLasso non-barrier pixels as outside, and ONLY push boundary seeds adjacent to `inLasso` (avoids multi-million stack spike!)
    for (let y = 0; y < bh; y++) {
      const row = y * bw;
      for (let x = 0; x < bw; x++) {
        const idx = row + x;
        if (!inLasso[idx] && closedBarrier[idx] === 0) {
          outside[idx] = 1;
          const touchesLasso =
            (x > 0 && inLasso[idx - 1]) ||
            (x + 1 < bw && inLasso[idx + 1]) ||
            (y > 0 && inLasso[idx - bw]) ||
            (y + 1 < bh && inLasso[idx + bw]);
          if (touchesLasso) {
            stack.push(x, y);
          }
        }
      }
    }
  }

  // Fast 4-connected scanline flood-fill
  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    let lx = x;
    while (lx > 0 && !outside[y * bw + lx - 1] && closedBarrier[y * bw + lx - 1] === 0) {
      lx--;
      outside[y * bw + lx] = 1;
    }
    let rx = x;
    while (rx < bw - 1 && !outside[y * bw + rx + 1] && closedBarrier[y * bw + rx + 1] === 0) {
      rx++;
      outside[y * bw + rx] = 1;
    }
    let spanUp = false;
    let spanDn = false;
    for (let cx = lx; cx <= rx; cx++) {
      if (y > 0) {
        const up = (y - 1) * bw + cx;
        const ok = !outside[up] && closedBarrier[up] === 0;
        if (!spanUp && ok) {
          outside[up] = 1;
          stack.push(cx, y - 1);
          spanUp = true;
        } else if (spanUp && !ok) {
          spanUp = false;
        }
      }
      if (y < bh - 1) {
        const dn = (y + 1) * bw + cx;
        const ok = !outside[dn] && closedBarrier[dn] === 0;
        if (!spanDn && ok) {
          outside[dn] = 1;
          stack.push(cx, y + 1);
          spanDn = true;
        } else if (spanDn && !ok) {
          spanDn = false;
        }
      }
    }
  }

  return outside;
}
