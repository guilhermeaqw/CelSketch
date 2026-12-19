import type { Point } from '../types/harmony';

export const MAX_SELECTION_RESIZE_PIXELS = 1000;

// Grow/shrink by `pixels` document pixels in one pass. Repeating the old
// 4-neighbour step N times is exactly a Manhattan-distance threshold, so a
// two-pass distance transform gives the same mask without N full scans.
// Outside the document is always unselected (it erodes border pixels).
export function resizeMask(mask: Uint8Array, w: number, h: number, expand: boolean, pixels = 1) {
  const n = Math.min(MAX_SELECTION_RESIZE_PIXELS, Math.max(0, Math.floor(pixels) || 0));
  const result = new Uint8Array(mask.length);
  if (!n) {
    result.set(mask);
    return result;
  }
  // Distance to the nearest "source" pixel, capped at n + 1 (all we compare).
  // Expand: source = selected. Contract: source = unselected or outside.
  const cap = n + 1;
  const dist = new Uint16Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (expand) dist[i] = mask[i] ? 0 : cap;
      else if (!mask[i]) dist[i] = 0;
      else dist[i] = x && y && x + 1 < w && y + 1 < h ? cap : 1;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let d = dist[i];
      if (x && dist[i - 1] + 1 < d) d = dist[i - 1] + 1;
      if (y && dist[i - w] + 1 < d) d = dist[i - w] + 1;
      dist[i] = d;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let d = dist[i];
      if (x + 1 < w && dist[i + 1] + 1 < d) d = dist[i + 1] + 1;
      if (y + 1 < h && dist[i + w] + 1 < d) d = dist[i + w] + 1;
      dist[i] = d;
      result[i] = expand ? Number(d <= n) : Number(d > n);
    }
  }
  return result;
}

// Directed grid edges keep the selected pixel on the right, including around holes.
export function maskContours(mask: Uint8Array, w: number, h: number): Point[][] {
  const stride = w + 1;
  const edges = new Uint8Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const v = i + y;
      if (!y || !mask[i-w]) edges[v] |= 1;
      if (x+1 === w || !mask[i+1]) edges[v+1] |= 2;
      if (y+1 === h || !mask[i+w]) edges[v+stride+1] |= 4;
      if (!x || !mask[i-1]) edges[v+stride] |= 8;
    }
  }
  const steps = [1, stride, -1, -stride];
  const polys: Point[][] = [];
  let corners = 0;
  for (let start = 0; start < edges.length; start++) {
    while (edges[start]) {
      const poly: Point[] = [];
      let v = start, dir = 0;
      while (!(edges[v] & (1 << dir))) dir++;
      do {
        if (++corners > 200000) throw new Error('Seleção muito complexa para editar.');
        poly.push({x: v % stride, y: Math.floor(v / stride)});
        do {
          edges[v] &= ~(1 << dir);
          v += steps[dir];
        } while (v !== start && (edges[v] & (1 << dir)));
        // At a diagonal contact, turn right to separate the two islands.
        dir = (dir + ((edges[v] & (1 << ((dir+1) % 4))) ? 1 : 3)) % 4;
      } while (v !== start);
      polys.push(poly);
    }
  }
  return polys;
}
