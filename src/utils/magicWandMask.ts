import { expandMaskInPlace } from './maskExpand';

export function buildWandMask(
  srcData: Uint8ClampedArray, width: number, height: number, sx: number, sy: number,
  tolerance: number, expandPx: number, closeGapPx: number
) {
  const startIdx = (sy * width + sx) * 4;
  const sr = srcData[startIdx];
  const sg = srcData[startIdx + 1];
  const sb = srcData[startIdx + 2];
  const sa = srcData[startIdx + 3];
  const totalPixels = width * height;

  const rawMatches = (idx: number) => {
    const p = idx * 4;
    if (sa < 20) return Math.abs(srcData[p + 3] - sa) <= tolerance;
    return (
      Math.abs(srcData[p] - sr) <= tolerance &&
      Math.abs(srcData[p + 1] - sg) <= tolerance &&
      Math.abs(srcData[p + 2] - sb) <= tolerance &&
      Math.abs(srcData[p + 3] - sa) <= tolerance
    );
  };

  let closedBarrier: Uint8Array | null = null;
  if (closeGapPx > 0) {
    // Square closing in ONE mask (same in-place spread as bucketMask):
    // each pass reads the far edge of its window before overwriting the
    // center, so no later read sees a modified pixel. This replaces five
    // full-canvas masks (barrier/dilateH/dilateV/erodeH/erodeV) and their
    // allocation + GC churn on every wand click.
    const radius = Math.max(1, Math.ceil(closeGapPx / 2));
    const rx = Math.min(radius, width - 1);
    const ry = Math.min(radius, height - 1);
    const mask = new Uint8Array(totalPixels);
    const lastRow = new Int32Array(width);
    for (let i = 0; i < totalPixels; i++) mask[i] = rawMatches(i) ? 0 : 1;

    function spread(value: 0 | 1) {
      const other = 1 - value;
      for (let row = 0; row < totalPixels; row += width) {
        let last = -rx - 1;
        for (let x = 0; x < rx; x++) {
          if (mask[row + x] === value) last = x;
        }
        for (let x = 0; x < width; x++) {
          const right = x + rx;
          if (right < width && mask[row + right] === value) last = right;
          mask[row + x] = last >= x - rx ? value : other;
        }
      }
      lastRow.fill(-ry - 1);
      for (let y = 0; y < ry; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (mask[row + x] === value) lastRow[x] = y;
        }
      }
      for (let y = 0; y < height; y++) {
        const bottom = y + ry;
        const source = bottom * width;
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (bottom < height && mask[source + x] === value) lastRow[x] = bottom;
          mask[row + x] = lastRow[x] >= y - ry ? value : other;
        }
      }
    }

    spread(1); // Dilate barriers.
    spread(0); // Erode them with the same clipped window.
    if (mask[sy * width + sx] === 0) closedBarrier = mask;
  }

  const visited = new Uint8Array(totalPixels);
  const stack: number[] = [sx, sy];
  const matches = (idx: number) => (closedBarrier ? closedBarrier[idx] === 0 : rawMatches(idx));
  let minX = width, minY = height, maxX = -1, maxY = -1;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    let lx = x;
    while (lx >= 0 && !visited[y * width + lx] && matches(y * width + lx)) lx--;
    lx++;
    let rx = x;
    while (rx < width && !visited[y * width + rx] && matches(y * width + rx)) rx++;
    rx--;
    if (lx <= rx) {
      if (lx < minX) minX = lx;
      if (rx > maxX) maxX = rx;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    let spanAbove = false;
    let spanBelow = false;
    for (let cx = lx; cx <= rx; cx++) {
      const idx = y * width + cx;
      visited[idx] = 1;
      if (y > 0) {
        const upIdx = (y - 1) * width + cx;
        const upMatch = !visited[upIdx] && matches(upIdx);
        if (!spanAbove && upMatch) { stack.push(cx, y - 1); spanAbove = true; }
        else if (spanAbove && !upMatch) spanAbove = false;
      }
      if (y < height - 1) {
        const dnIdx = (y + 1) * width + cx;
        const dnMatch = !visited[dnIdx] && matches(dnIdx);
        if (!spanBelow && dnMatch) { stack.push(cx, y + 1); spanBelow = true; }
        else if (spanBelow && !dnMatch) spanBelow = false;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;

  const exMinX = Math.max(0, minX - expandPx);
  const exMinY = Math.max(0, minY - expandPx);
  const exMaxX = Math.min(width - 1, maxX + expandPx);
  const exMaxY = Math.min(height - 1, maxY + expandPx);
  const mask = expandMaskInPlace(visited, width, height, expandPx, exMinX, exMinY, exMaxX, exMaxY);
  return { mask, exMinX, exMinY, exMaxX, exMaxY };
}
