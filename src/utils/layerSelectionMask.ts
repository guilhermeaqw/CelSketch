import type { Point } from '../types/harmony';

// One document pixel per click. Outside the document is always unselected.
export function resizeMask(mask: Uint8Array, w: number, h: number, expand: boolean) {
  const result = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (expand) {
        result[i] = mask[i] || (x && mask[i-1]) || (x+1 < w && mask[i+1]) ||
          (y && mask[i-w]) || (y+1 < h && mask[i+w]) || 0;
      } else if (x && y && x+1 < w && y+1 < h) {
        result[i] = mask[i] & mask[i-1] & mask[i+1] & mask[i-w] & mask[i+w];
      }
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
