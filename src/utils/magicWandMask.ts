import { buildBucketMask } from './bucketMask';

export function buildWandMask(
  srcData: Uint8ClampedArray, width: number, height: number, sx: number, sy: number,
  tolerance: number, expandPx: number, closeGapPx: number
) {
  const startIdx = (sy * width + sx) * 4;
  const sr = srcData[startIdx];
  const sg = srcData[startIdx + 1];
  const sb = srcData[startIdx + 2];
  const sa = srcData[startIdx + 3];
  // Share the bucket's maximal runs. A translucent seed uses its own
  // alpha as the reference, even when the tolerance is zero.
  const result = buildBucketMask(srcData, width, height, sx, sy,
    { sr, sg, sb, sa }, tolerance, expandPx, closeGapPx, null, undefined, true);
  if (!result) return null;
  const { visited: mask, exMinX, exMinY, bw, bh, filledCount } = result;
  const exMaxX = exMinX + bw - 1, exMaxY = exMinY + bh - 1;
  if (expandPx) {
    for (let y = exMinY; y <= exMaxY; y++) {
      const end = y * width + exMaxX;
      for (let i = y * width + exMinX; i <= end; i++) if (mask[i]) mask[i] = 1;
    }
  }
  return { mask, exMinX, exMinY, exMaxX, exMaxY, filledCount };
}
