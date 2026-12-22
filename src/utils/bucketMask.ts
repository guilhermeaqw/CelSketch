// Grow the connected region and expand its edges in the same byte mask.
export function buildBucketMask(
  srcData: Uint8ClampedArray,
  width: number,
  height: number,
  sx: number,
  sy: number,
  seed: { sr: number; sg: number; sb: number; sa: number },
  tolerance: number,
  expandPx: number,
  closeGapPx: number,
  clipMask: Uint8Array | null,
  // 1 byte/pixel alpha plane cached for large canvases where the RGBA
  // source does not fit the bucket cache. Only transparent seeds use it;
  // srcData may be empty then.
  alphaPlane?: Uint8Array,
  relativeAlpha = false
) {
  const { sr, sg, sb, sa } = seed;
  const totalPixels = width * height;
  const alphaAt = (idx: number) => alphaPlane ? alphaPlane[idx] : srcData[idx * 4 + 3];
  const rawMatches = (idx: number) => {
    if (clipMask && !clipMask[idx]) return false;
    const p = idx * 4;
    if (sa < 20) {
      // Filling transparent region: stop at any opaque stroke (including pure white lineart!)
      return relativeAlpha ? Math.abs(alphaAt(idx) - sa) <= tolerance : alphaAt(idx) <= tolerance;
    }
    return (
      Math.abs(srcData[p] - sr) <= tolerance &&
      Math.abs(srcData[p + 1] - sg) <= tolerance &&
      Math.abs(srcData[p + 2] - sb) <= tolerance &&
      Math.abs(srcData[p + 3] - sa) <= tolerance
    );
  };

  // Close gaps in one mask. Each pass reads the far edge of the window
  // before overwriting its center, so no later read sees a modified pixel.
  function closeFillGaps(): Uint8Array | null {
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

      // Track the last matching row per column while reading contiguous rows.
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
    return mask[sy * width + sx] === 0 ? mask : null;
  }

  const closedBarrier = closeGapPx > 0 ? closeFillGaps() : null;

  const visited = new Uint8Array(totalPixels);
  // Discover and mark a whole horizontal run before pushing it. Adjacent
  // rows can then skip every queued run, even on shapes with many holes.
  const stack: number[] = [];
  // Transparent fills only need the alpha byte. For closed barriers the
  // same scan reads a packed byte mask instead of four color components.
  const alphaOnly = (!relativeAlpha || sa === 0) && !closedBarrier && sa < 20 && !clipMask;
  const matches = (idx: number) => closedBarrier ? !closedBarrier[idx] : rawMatches(idx);
  // Packed equality is only a shortcut for exact matches. Fall back to
  // per-channel tolerance at every color transition, including alpha.
  const packed = !closedBarrier && !clipMask && sa >= 20 && srcData.byteOffset % 4 === 0 &&
    srcData.byteLength === totalPixels * 4 ? new Uint32Array(srcData.buffer, srcData.byteOffset, totalPixels) : null;
  const seedPixel = packed?.[sy * width + sx];
  let filledCount = 0;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  const fullRows = new Uint8Array(height);
  function scan(y: number, from: number, to: number) {
    if (fullRows[y]) return;
    const row = y * width;
    for (let x = from; x <= to; x++) {
      if (visited[row + x]) continue;
      let left = x;
      // A previously discovered run is maximal. There cannot be a visited
      // pixel in this run once its first unvisited seed has matched.
      if (alphaOnly) {
        if (alphaAt(row + x) > tolerance) continue;
        while (left > 0 && alphaAt(row + left - 1) <= tolerance) left--;
        while (x + 1 < width && alphaAt(row + x + 1) <= tolerance) x++;
      } else if (packed) {
        if (packed[row + x] !== seedPixel && !matches(row + x)) continue;
        while (left > 0 && (packed[row + left - 1] === seedPixel || matches(row + left - 1))) left--;
        while (x + 1 < width && (packed[row + x + 1] === seedPixel || matches(row + x + 1))) x++;
      } else {
        if (!matches(row + x)) continue;
        while (left > 0 && matches(row + left - 1)) left--;
        while (x + 1 < width && matches(row + x + 1)) x++;
      }
      visited.fill(1, row + left, row + x + 1);
      filledCount += x - left + 1;
      minX = Math.min(minX, left);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      if (left === 0 && x === width - 1) fullRows[y] = 1;
      stack.push(row + left, x);
    }
  }
  scan(sy, sx, sx);
  while (stack.length) {
    const right = stack.pop()!;
    const start = stack.pop()!;
    const y = Math.floor(start / width);
    const left = start - y * width;
    if (y > 0) scan(y - 1, left, right);
    if (y + 1 < height) scan(y + 1, left, right);
  }

  if (filledCount === 0 || maxX < minX || maxY < minY) return null;

  // Optional edge expansion (1px-4px) to eliminate anti-aliased white halos around lineart
  const exMinX = Math.max(0, minX - expandPx);
  const exMinY = Math.max(0, minY - expandPx);
  const exMaxX = Math.min(width - 1, maxX + expandPx);
  const exMaxY = Math.min(height - 1, maxY + expandPx);
  const bw = exMaxX - exMinX + 1;
  const bh = exMaxY - exMinY + 1;

  // Alternate frontier labels in visited. A processed pixel (3) never needs
  // to expand again. Border pixels can receive color but cannot propagate it.
  for (let pass = 0; pass < expandPx && filledCount < bw * bh; pass++) {
    const current = 1 + (pass & 1);
    const next = 3 - current;
    const yStart = Math.max(1, minY - pass);
    const yEnd = Math.min(height - 2, maxY + pass);
    const xStart = Math.max(1, minX - pass);
    const xEnd = Math.min(width - 2, maxX + pass);
    const before = filledCount;
    for (let y = yStart; y <= yEnd; y++) {
      const row = y * width;
      for (let i = row + xStart; i <= row + xEnd; i++) {
        if (visited[i] !== current) continue;
        visited[i] = 3;
        if (!visited[i - 1] && (!clipMask || clipMask[i - 1])) {
          visited[i - 1] = next;
          filledCount++;
        }
        if (!visited[i + 1] && (!clipMask || clipMask[i + 1])) {
          visited[i + 1] = next;
          filledCount++;
        }
        if (!visited[i - width] && (!clipMask || clipMask[i - width])) {
          visited[i - width] = next;
          filledCount++;
        }
        if (!visited[i + width] && (!clipMask || clipMask[i + width])) {
          visited[i + width] = next;
          filledCount++;
        }
      }
    }
    if (filledCount === before) break;
  }

  return { visited, filledCount, exMinX, exMinY, bw, bh };
}
