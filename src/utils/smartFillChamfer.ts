/**
 * 2-Pass Chamfer 3-4 Distance Transform — O(W*H) independent of radius!
 * Produces smooth circular morphological closing (no boxy square corners) to seal hand-drawn lineart gaps.
 */
function chamferDistanceFrom(
  mask: Uint8Array, w: number, h: number, targetVal: 0 | 1
): Uint16Array {
  const total = w * h;
  const INF = 60000;
  const dist = new Uint16Array(total);
  for (let i = 0; i < total; i++) {
    dist[i] = mask[i] === targetVal ? 0 : INF;
  }
  return chamferRelax(dist, w, h);
}

// Second closing transform, seeded straight from the first distance field:
// dilated[i] is 1 exactly where d1[i] <= thresh, and erosion distance is 0
// where dilated is 0. Reusing the same buffer (each cell is read before it
// is overwritten) skips the dilated mask, a second Uint16 field, and one
// full pass per gap size tried by the rescue schedule.
function chamferDistanceFromDilated(
  d1: Uint16Array, w: number, h: number, thresh: number
): Uint16Array {
  const total = w * h;
  const INF = 60000;
  for (let i = 0; i < total; i++) {
    d1[i] = d1[i] <= thresh ? INF : 0;
  }
  return chamferRelax(d1, w, h);
}

function chamferRelax(dist: Uint16Array, w: number, h: number): Uint16Array {
  // Forward pass (top-left -> bottom-right)
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      let d = dist[i];
      if (d === 0) continue;
      if (x > 0) {
        const c = dist[i - 1] + 3;
        if (c < d) d = c;
      }
      if (y > 0) {
        const up = i - w;
        const c = dist[up] + 3;
        if (c < d) d = c;
        if (x > 0) {
          const c2 = dist[up - 1] + 4;
          if (c2 < d) d = c2;
        }
        if (x < w - 1) {
          const c3 = dist[up + 1] + 4;
          if (c3 < d) d = c3;
        }
      }
      dist[i] = d;
    }
  }

  // Backward pass (bottom-right -> top-left)
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const i = row + x;
      let d = dist[i];
      if (d === 0) continue;
      if (x < w - 1) {
        const c = dist[i + 1] + 3;
        if (c < d) d = c;
      }
      if (y < h - 1) {
        const dn = i + w;
        const c = dist[dn] + 3;
        if (c < d) d = c;
        if (x < w - 1) {
          const c2 = dist[dn + 1] + 4;
          if (c2 < d) d = c2;
        }
        if (x > 0) {
          const c3 = dist[dn - 1] + 4;
          if (c3 < d) d = c3;
        }
      }
      dist[i] = d;
    }
  }

  return dist;
}

export function chamferMorphClose(barrier: Uint8Array, w: number, h: number, gapPx: number): Uint8Array {
  if (gapPx <= 0) return barrier;
  const radius = Math.max(1, Math.ceil(gapPx / 2));
  const thresh = radius * 3;
  const total = w * h;

  // 1. Circular dilation of barrier (seals gaps up to ~2*radius px),
  //    kept as a distance field instead of a materialized mask.
  const d1 = chamferDistanceFrom(barrier, w, h, 1);

  // 2. Circular erosion back to original stroke thickness while keeping
  //    sealed gaps bridged, reusing the same distance buffer.
  const d2 = chamferDistanceFromDilated(d1, w, h, thresh);
  const closed = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (d2[i] > thresh) closed[i] = 1;
  }
  return closed;
}
