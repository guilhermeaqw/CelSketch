import type { Point } from '../types/harmony';

// Walk directed pixel edges with the selected pixel on the right. Every
// closed loop has a top edge, so only those edges need a visited bit.
export function traceWandContour(
  mask: Uint8Array, width: number, height: number,
  minX: number, minY: number, maxX: number, maxY: number
) {
  const inverted = !!(mask[0] || mask[width - 1] || mask[mask.length - width] || mask[mask.length - 1]);
  if (inverted) {
    minX = minY = 0;
    maxX = width - 1;
    maxY = height - 1;
  }
  const polys = walkMaskEdges(mask, width, minX, minY, maxX, maxY, inverted ? 0 : 1);
  if (polys.length) return { poly: polys[0], polys, inverted };
  return inverted ? wholePage(width, height) : null;
}

export function walkMaskEdges(mask: Uint8Array, width: number, minX: number, minY: number,
  maxX: number, maxY: number, target: number) {
  const inside = (x: number, y: number) => x >= minX && y >= minY && x <= maxX && y <= maxY &&
    mask[y * width + x] === target;
  const dx = [1, 0, -1, 0], dy = [0, 1, 0, -1];
  const seen = new Uint8Array(Math.ceil(mask.length / 8));
  const polys: Point[][] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const i = y * width + x;
      if (mask[i] !== target || (y && mask[i - width] === target) || (seen[i >> 3] & (1 << (i & 7)))) continue;
      let px = x, py = y, dir = 0;
      const loop: Point[] = [];
      do {
        if (dir === 0) {
          const idx = py * width + px;
          seen[idx >> 3] |= 1 << (idx & 7);
        }
        const fx = px + dx[dir], fy = py + dy[dir];
        const left = (dir + 3) % 4;
        const lx = fx + dx[left], ly = fy + dy[left];
        const vx = px + Number(dir === 0 || dir === 1);
        const vy = py + Number(dir === 1 || dir === 2);
        if (!inside(fx, fy)) {
          dir = (dir + 1) % 4;
        } else if (inside(lx, ly)) {
          dir = left;
          px = lx;
          py = ly;
        } else {
          px = fx;
          py = fy;
          continue;
        }
        loop.push({ x: vx, y: vy });
      } while (px !== x || py !== y || dir !== 0);
      polys.push(loop);
    }
  }
  return polys;
}

export function wholePage(width: number, height: number) {
  const poly = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  return { poly, polys: [poly], inverted: false };
}
