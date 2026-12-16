import { floodOutsideSea } from './smartFillBarriers';

interface EnclosureOptions {
  inLasso: Uint8Array;
  clipMask: Uint8Array | null;
  bw: number;
  bh: number;
  fullFrameMode: boolean;
  lassoArea: number;
  bridgeInternalLines: boolean;
  expandPx: number;
}

export function buildEnclosureMask(
  rawBarrier: Uint8Array,
  closedBarrier: Uint8Array,
  isRescue: boolean,
  options: EnclosureOptions
) {
  const { inLasso, clipMask, bw, bh, fullFrameMode, lassoArea, bridgeInternalLines, expandPx } = options;
  const localTotal = bw * bh;
  const outside = floodOutsideSea(closedBarrier, inLasso, bw, bh, fullFrameMode);

  // Collect strictly interior non-barrier pixels
  let mask = new Uint8Array(localTotal);
  // Closing can add pixels at corners even when the contour still leaks.
  // Require enclosed free space before accepting this gap size.
  let interiorCount = 0;
  let rawEmptyCount = 0;
  let fMinX = bw;
  let fMinY = bh;
  let fMaxX = -1;
  let fMaxY = -1;

  for (let y = 0; y < bh; y++) {
    const row = y * bw;
    for (let x = 0; x < bw; x++) {
      const idx = row + x;
      if (!inLasso[idx] || outside[idx] || rawBarrier[idx] !== 0) continue;
      if (clipMask && !clipMask[idx]) continue;
      mask[idx] = 1;
      rawEmptyCount++;
      if (!closedBarrier[idx]) interiorCount++;
      if (x < fMinX) fMinX = x;
      if (x > fMaxX) fMaxX = x;
      if (y < fMinY) fMinY = y;
      if (y > fMaxY) fMaxY = y;
    }
  }

  // Guard against empty results or runaway rescue filling the entire canvas/lasso
  const maxSaneArea = fullFrameMode ? Math.floor(localTotal * 0.9) : Math.floor(lassoArea * 0.95);
  if (interiorCount < 8 || (isRescue && rawEmptyCount > maxSaneArea)) {
    return null;
  }

  // Optional solid-base bridging of strictly interior lineart strokes (never touches outside!)
  if (bridgeInternalLines) {
    for (let y = 1; y < bh - 1; y++) {
      const row = y * bw;
      for (let x = 1; x < bw - 1; x++) {
        const idx = row + x;
        if (mask[idx] || !inLasso[idx] || outside[idx]) continue;
        if (clipMask && !clipMask[idx]) continue;
        const touchesOut =
          outside[idx - 1] ||
          outside[idx + 1] ||
          outside[idx - bw] ||
          outside[idx + bw] ||
          outside[idx - bw - 1] ||
          outside[idx - bw + 1] ||
          outside[idx + bw - 1] ||
          outside[idx + bw + 1];
        if (!touchesOut) {
          mask[idx] = 1;
          if (x < fMinX) fMinX = x;
          if (x > fMaxX) fMaxX = x;
          if (y < fMinY) fMinY = y;
          if (y > fMaxY) fMaxY = y;
        }
      }
    }
  }

  // Anti-halo edge expansion (at least 2px) clamped strictly to `!outside` so it tucks cleanly under lineart!
  const effectiveExpand = Math.max(2, expandPx);
  const exMinX = Math.max(0, fMinX - effectiveExpand);
  const exMinY = Math.max(0, fMinY - effectiveExpand);
  const exMaxX = Math.min(bw - 1, fMaxX + effectiveExpand);
  const exMaxY = Math.min(bh - 1, fMaxY + effectiveExpand);

  for (let pass = 0; pass < effectiveExpand; pass++) {
    const nextMask = new Uint8Array(mask);
    const yStart = Math.max(1, exMinY);
    const yEnd = Math.min(bh - 2, exMaxY);
    const xStart = Math.max(1, exMinX);
    const xEnd = Math.min(bw - 2, exMaxX);
    for (let y = yStart; y <= yEnd; y++) {
      const row = y * bw;
      for (let x = xStart; x <= xEnd; x++) {
        const i = row + x;
        if (!mask[i]) continue;
        if (!outside[i - 1] && inLasso[i - 1] && (!clipMask || clipMask[i - 1])) nextMask[i - 1] = 1;
        if (!outside[i + 1] && inLasso[i + 1] && (!clipMask || clipMask[i + 1])) nextMask[i + 1] = 1;
        if (!outside[i - bw] && inLasso[i - bw] && (!clipMask || clipMask[i - bw])) nextMask[i - bw] = 1;
        if (!outside[i + bw] && inLasso[i + bw] && (!clipMask || clipMask[i + bw])) nextMask[i + bw] = 1;
      }
    }
    mask = nextMask;
  }

  return { mask, exMinX, exMinY, exMaxX, exMaxY };
}
