import { walkMaskEdges } from './magicWandContour';
import type { Point } from '../types/harmony';

function simplifyLoopRDP(pts: Point[], eps: number): Point[] {
  const n = pts.length;
  if (n <= 4) return pts;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const epsSq = eps * eps;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const first = pts[start];
    const last = pts[end];
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const lenSq = dx * dx + dy * dy;

    let maxDistSq = -1;
    let maxIdx = start;
    for (let i = start + 1; i < end; i++) {
      const p = pts[i];
      let distSq: number;
      if (lenSq < 0.0001) {
        distSq = (p.x - first.x) ** 2 + (p.y - first.y) ** 2;
      } else {
        const t = Math.max(0, Math.min(1, ((p.x - first.x) * dx + (p.y - first.y) * dy) / lenSq));
        const px = first.x + t * dx;
        const py = first.y + t * dy;
        distSq = (p.x - px) ** 2 + (p.y - py) ** 2;
      }
      if (distSq > maxDistSq) {
        maxDistSq = distSq;
        maxIdx = i;
      }
    }
    if (maxDistSq > epsSq) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

/**
 * Extracts ALL closed boundary contours (both outer islands AND inner holes!)
 * from a binary mask using directed grid-boundary edge chaining.
 * Runs in O(perimeter) time and never overflows the call stack.
 */
export function extractAllMaskContours(mask: Uint8Array, w: number, h: number, invScale: number, exact = false): Point[][] {
  if (exact) {
    const loops = walkMaskEdges(mask, w, 0, 0, w - 1, h - 1, 1);
    if (invScale !== 1) for (const loop of loops) for (const p of loop) {
      p.x *= invScale;
      p.y *= invScale;
    }
    return loops;
  }
  // Collect directed unit edges on pixel grid corners (0..w, 0..h):
  // Inside pixel (x,y) is to the RIGHT of every directed edge (CW for outer boundary, CCW for holes).
  const stride = w + 1;
  // Map startVertexKey -> array of endVertexKeys (usually 1, at most 2 at saddle corners)
  const edges = new Map<number, number[]>();
  const addEdge = (x0: number, y0: number, x1: number, y1: number) => {
    const k0 = y0 * stride + x0;
    const k1 = y1 * stride + x1;
    const arr = edges.get(k0);
    if (arr) arr.push(k1);
    else edges.set(k0, [k1]);
  };

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (!mask[row + x]) continue;
      // Top edge (left -> right)
      if (y === 0 || !mask[(y - 1) * w + x]) addEdge(x, y, x + 1, y);
      // Right edge (top -> bottom)
      if (x === w - 1 || !mask[row + x + 1]) addEdge(x + 1, y, x + 1, y + 1);
      // Bottom edge (right -> left)
      if (y === h - 1 || !mask[(y + 1) * w + x]) addEdge(x + 1, y + 1, x, y + 1);
      // Left edge (bottom -> top)
      if (x === 0 || !mask[row + x - 1]) addEdge(x, y + 1, x, y);
    }
  }

  const loops: Point[][] = [];
  const entries = edges.entries();
  let entry = entries.next();
  while (!entry.done) {
    const [startKey, startNextList] = entry.value;
    if (!startNextList.length) { entry = entries.next(); continue; }
    let currKey = startKey;
    let nextKey = startNextList.pop()!;
    if (startNextList.length === 0) edges.delete(startKey);

    const rawPts: Point[] = [
      { x: (currKey % stride) * invScale, y: Math.floor(currKey / stride) * invScale }
    ];
    let prevDx = (nextKey % stride) - (currKey % stride);
    let prevDy = Math.floor(nextKey / stride) - Math.floor(currKey / stride);
    currKey = nextKey;

    let guard = 0;
    const maxSteps = w * h * 2 + 16;
    while (currKey !== startKey && guard < maxSteps) {
      guard++;
      const list = edges.get(currKey);
      if (!list || list.length === 0) break;
      // At a saddle vertex (2 outgoing edges), prefer turning right to keep loops simple/non-crossing
      let chosenIdx = list.length - 1;
      if (list.length > 1) {
        const cx = currKey % stride;
        const cy = Math.floor(currKey / stride);
        for (let i = 0; i < list.length; i++) {
          const nx = list[i] % stride;
          const ny = Math.floor(list[i] / stride);
          const dx = nx - cx;
          const dy = ny - cy;
          // Right turn relative to (prevDx, prevDy) in screen coords (y-down) is cross > 0: prevDx*dy - prevDy*dx > 0
          if (prevDx * dy - prevDy * dx > 0) {
            chosenIdx = i;
            break;
          }
        }
      }
      nextKey = list.splice(chosenIdx, 1)[0];
      if (list.length === 0) edges.delete(currKey);

      const cx = currKey % stride;
      const cy = Math.floor(currKey / stride);
      const dx = (nextKey % stride) - cx;
      const dy = Math.floor(nextKey / stride) - cy;
      // Only emit corner vertices where direction changes (huge speedup!)
      if (dx !== prevDx || dy !== prevDy) {
        rawPts.push({ x: cx * invScale, y: cy * invScale });
      }
      prevDx = dx;
      prevDy = dy;
      currKey = nextKey;
    }

    if (rawPts.length >= 3) {
      const simplified = simplifyLoopRDP(rawPts, 1.35 * invScale);
      if (simplified.length >= 3) {
        loops.push(simplified);
      }
    }
  }

  return loops;
}
