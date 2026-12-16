export function buildSilhouetteMask(
  rawBarrier: Uint8Array, closedBarrier: Uint8Array, clipMask: Uint8Array | null,
  width: number, height: number, cx0: number, cy0: number, isRescue: boolean
) {
  const total = width * height;
  // Find nearest clear seed pixel within 8px of click (in case user clicked right on a line edge)
  let seedX = -1;
  let seedY = -1;
  if (closedBarrier[cy0 * width + cx0] === 0) {
    seedX = cx0;
    seedY = cy0;
  } else {
    outer: for (let r = 1; r <= 8; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = cx0 + dx;
          const ny = cy0 + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && closedBarrier[ny * width + nx] === 0) {
            seedX = nx;
            seedY = ny;
            break outer;
          }
        }
      }
    }
  }
  if (seedX < 0) return null;

  // Flood-fill starting directly from the user's click point!
  const reached = new Uint8Array(total);
  const stack: number[] = [seedX, seedY];
  reached[seedY * width + seedX] = 1;
  let reachedBorder = false;
  let reachedCount = 0;
  let rMinX = width;
  let rMinY = height;
  let rMaxX = -1;
  let rMaxY = -1;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    let lx = x;
    while (lx > 0 && !reached[y * width + lx - 1] && closedBarrier[y * width + lx - 1] === 0) {
      lx--;
      reached[y * width + lx] = 1;
    }
    let rx = x;
    while (rx < width - 1 && !reached[y * width + rx + 1] && closedBarrier[y * width + rx + 1] === 0) {
      rx++;
      reached[y * width + rx] = 1;
    }
    reachedCount += rx - lx + 1;
    if (lx === 0 || rx === width - 1 || y === 0 || y === height - 1) {
      reachedBorder = true;
    }
    if (lx < rMinX) rMinX = lx;
    if (rx > rMaxX) rMaxX = rx;
    if (y < rMinY) rMinY = y;
    if (y > rMaxY) rMaxY = y;

    let spanUp = false;
    let spanDn = false;
    for (let cx = lx; cx <= rx; cx++) {
      if (y > 0) {
        const up = (y - 1) * width + cx;
        const ok = !reached[up] && closedBarrier[up] === 0;
        if (!spanUp && ok) {
          reached[up] = 1;
          stack.push(cx, y - 1);
          spanUp = true;
        } else if (spanUp && !ok) {
          spanUp = false;
        }
      }
      if (y < height - 1) {
        const dn = (y + 1) * width + cx;
        const ok = !reached[dn] && closedBarrier[dn] === 0;
        if (!spanDn && ok) {
          reached[dn] = 1;
          stack.push(cx, y + 1);
          spanDn = true;
        } else if (spanDn && !ok) {
          spanDn = false;
        }
      }
    }
  }

  if (reachedBorder) {
    // User clicked OUTSIDE the drawing -> INVERT `reached` to fill the ENTIRE character silhouette!
    const outside = reached;
    let mask = new Uint8Array(total);
    let rawEmptyCount = 0;
    let fMinX = width;
    let fMinY = height;
    let fMaxX = -1;
    let fMaxY = -1;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        if (outside[idx] || rawBarrier[idx] !== 0) continue;
        if (clipMask && !clipMask[idx]) continue;
        mask[idx] = 1;
        rawEmptyCount++;
        if (x < fMinX) fMinX = x;
        if (x > fMaxX) fMaxX = x;
        if (y < fMinY) fMinY = y;
        if (y > fMaxY) fMaxY = y;
      }
    }

    // If outside flood leaked into the whole drawing (gap too wide for this tryGap), escalate to next tryGap!
    if (rawEmptyCount < 16 || (isRescue && rawEmptyCount > Math.floor(total * 0.92))) {
      return null;
    }

    // Solid silhouette: bridge internal lineart strokes that don't touch the outside background
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (mask[idx] || outside[idx]) continue;
        if (clipMask && !clipMask[idx]) continue;
        const touchesOut =
          outside[idx - 1] ||
          outside[idx + 1] ||
          outside[idx - width] ||
          outside[idx + width] ||
          outside[idx - width - 1] ||
          outside[idx - width + 1] ||
          outside[idx + width - 1] ||
          outside[idx + width + 1];
        if (!touchesOut) {
          mask[idx] = 1;
          if (x < fMinX) fMinX = x;
          if (x > fMaxX) fMaxX = x;
          if (y < fMinY) fMinY = y;
          if (y > fMaxY) fMaxY = y;
        }
      }
    }

    // Smart 2px anti-halo tuck strictly inside `!outside` (ZERO white halo inside, ZERO bleed outside!)
    const expandPx = 2;
    const exMinX = Math.max(0, fMinX - expandPx);
    const exMinY = Math.max(0, fMinY - expandPx);
    const exMaxX = Math.min(width - 1, fMaxX + expandPx);
    const exMaxY = Math.min(height - 1, fMaxY + expandPx);
    for (let pass = 0; pass < expandPx; pass++) {
      const nextMask = new Uint8Array(mask);
      const yStart = Math.max(1, exMinY);
      const yEnd = Math.min(height - 2, exMaxY);
      const xStart = Math.max(1, exMinX);
      const xEnd = Math.min(width - 2, exMaxX);
      for (let y = yStart; y <= yEnd; y++) {
        const row = y * width;
        for (let x = xStart; x <= xEnd; x++) {
          const i = row + x;
          if (!mask[i]) continue;
          if (!outside[i - 1] && (!clipMask || clipMask[i - 1])) nextMask[i - 1] = 1;
          if (!outside[i + 1] && (!clipMask || clipMask[i + 1])) nextMask[i + 1] = 1;
          if (!outside[i - width] && (!clipMask || clipMask[i - width])) nextMask[i - width] = 1;
          if (!outside[i + width] && (!clipMask || clipMask[i + width])) nextMask[i + width] = 1;
        }
      }
      mask = nextMask;
    }
    return { mask, exMinX, exMinY, exMaxX, exMaxY, reachedBorder };
  } else {
    // User clicked INSIDE an enclosed region -> fill that enclosed region cleanly!
    if (reachedCount < 4) return null;
    let mask = reached;
    if (clipMask) {
      for (let i = 0; i < total; i++) {
        if (mask[i] && !clipMask[i]) mask[i] = 0;
      }
    }
    const expandPx = 2;
    const exMinX = Math.max(0, rMinX - expandPx);
    const exMinY = Math.max(0, rMinY - expandPx);
    const exMaxX = Math.min(width - 1, rMaxX + expandPx);
    const exMaxY = Math.min(height - 1, rMaxY + expandPx);
    for (let pass = 0; pass < expandPx; pass++) {
      const nextMask = new Uint8Array(mask);
      const yStart = Math.max(1, exMinY);
      const yEnd = Math.min(height - 2, exMaxY);
      const xStart = Math.max(1, exMinX);
      const xEnd = Math.min(width - 2, exMaxX);
      for (let y = yStart; y <= yEnd; y++) {
        const row = y * width;
        for (let x = xStart; x <= xEnd; x++) {
          const i = row + x;
          if (!mask[i]) continue;
          if (!clipMask || clipMask[i - 1]) nextMask[i - 1] = 1;
          if (!clipMask || clipMask[i + 1]) nextMask[i + 1] = 1;
          if (!clipMask || clipMask[i - width]) nextMask[i - width] = 1;
          if (!clipMask || clipMask[i + width]) nextMask[i + width] = 1;
        }
      }
      mask = nextMask;
    }
    return { mask, exMinX, exMinY, exMaxX, exMaxY, reachedBorder };
  }
}
