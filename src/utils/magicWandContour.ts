import type { Point } from '../types/harmony';

function simplifyContourRDP(pts: Point[], eps: number): Point[] {
  const n = pts.length;
  if (n <= 4) return pts;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const epsSq = eps * eps;
  // Iterative stack avoids RangeError: Maximum call stack size exceeded on complex 4K contours!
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

export function traceWandContour(
  mask: Uint8Array, width: number, height: number,
  exMinX: number, exMinY: number, exMaxX: number, exMaxY: number
): { poly: Point[]; inverted: boolean } | null {
  const totalPixels = width * height;
  // Check if the user clicked the EXTERIOR background surrounding a drawing:
  // In that case, `mask` touches the canvas corners and the drawing itself is a HOLE inside `mask`!
  // Trace the outer contour of the largest interior (complement `!mask`) component and return `{ poly, inverted: true }`
  // so marching ants hug the exact character outline (and Invert Selection cleanly selects the character!).
  const touchesExterior =
    mask[0] === 1 ||
    mask[width - 1] === 1 ||
    mask[(height - 1) * width] === 1 ||
    mask[height * width - 1] === 1;

  let traceMask = mask;
  let traceMinX = exMinX;
  let traceMinY = exMinY;
  let traceMaxX = exMaxX;
  let traceMaxY = exMaxY;
  let startPx = -1;
  let startPy = -1;
  let isInverted = false;

  if (touchesExterior) {
    // Build complement mask (enclosed drawing pixels = 1) and find largest connected component
    const compVisited = new Uint8Array(totalPixels);
    let bestArea = 0;
    let bestStartX = -1;
    let bestStartY = -1;
    let bestMinX = width, bestMinY = height, bestMaxX = -1, bestMaxY = -1;
    const invMask = new Uint8Array(totalPixels);
    let anyInv = false;
    for (let i = 0; i < totalPixels; i++) {
      if (!mask[i]) {
        invMask[i] = 1;
        anyInv = true;
      }
    }
    if (!anyInv) return null; // Completely blank canvas — nothing to select around!

    const cStack: number[] = [];
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx0 = row + x;
        if (!invMask[idx0] || compVisited[idx0]) continue;
        let area = 0;
        let cMinX = x, cMaxX = x, cMinY = y, cMaxY = y;
        let topLeftX = x, topLeftY = y;
        cStack.push(x, y);
        compVisited[idx0] = 1;
        while (cStack.length > 0) {
          const cy = cStack.pop()!;
          const cx = cStack.pop()!;
          area++;
          if (cx < cMinX) cMinX = cx;
          if (cx > cMaxX) cMaxX = cx;
          if (cy < cMinY) cMinY = cy;
          if (cy > cMaxY) cMaxY = cy;
          if (cy < topLeftY || (cy === topLeftY && cx < topLeftX)) {
            topLeftX = cx;
            topLeftY = cy;
          }
          // 4-neighbors
          if (cx > 0) {
            const ni = cy * width + (cx - 1);
            if (invMask[ni] && !compVisited[ni]) { compVisited[ni] = 1; cStack.push(cx - 1, cy); }
          }
          if (cx < width - 1) {
            const ni = cy * width + (cx + 1);
            if (invMask[ni] && !compVisited[ni]) { compVisited[ni] = 1; cStack.push(cx + 1, cy); }
          }
          if (cy > 0) {
            const ni = (cy - 1) * width + cx;
            if (invMask[ni] && !compVisited[ni]) { compVisited[ni] = 1; cStack.push(cx, cy - 1); }
          }
          if (cy < height - 1) {
            const ni = (cy + 1) * width + cx;
            if (invMask[ni] && !compVisited[ni]) { compVisited[ni] = 1; cStack.push(cx, cy + 1); }
          }
        }
        if (area > bestArea) {
          bestArea = area;
          bestStartX = topLeftX;
          bestStartY = topLeftY;
          bestMinX = cMinX;
          bestMinY = cMinY;
          bestMaxX = cMaxX;
          bestMaxY = cMaxY;
        }
      }
    }
    if (bestArea < 4 || bestStartX === -1) return null;
    traceMask = invMask;
    traceMinX = bestMinX;
    traceMinY = bestMinY;
    traceMaxX = bestMaxX;
    traceMaxY = bestMaxY;
    startPx = bestStartX;
    startPy = bestStartY;
    isInverted = true;
  } else {
    // Interior selection: Moore-Neighbor starting pixel on top-left of mask
    outer: for (let y = exMinY; y <= exMaxY; y++) {
      const row = y * width;
      for (let x = exMinX; x <= exMaxX; x++) {
        if (mask[row + x]) {
          startPx = x;
          startPy = y;
          break outer;
        }
      }
    }
  }
  if (startPx === -1) return null;

  // 8-neighbor clockwise offsets starting from West (left)
  const dirs = [
    [-1, 0], [-1, -1], [0, -1], [1, -1],
    [1, 0], [1, 1], [0, 1], [-1, 1]
  ];
  const contour: Point[] = [];
  let cx = startPx;
  let cy = startPy;
  let backDir = 0; // entered from West (guaranteed empty since startPx is leftmost on top row)
  const maxSteps = Math.min(200_000, (traceMaxX - traceMinX + traceMaxY - traceMinY) * 20 + 256);

  for (let step = 0; step < maxSteps; step++) {
    contour.push({ x: cx, y: cy });
    let found = false;
    for (let i = 1; i <= 8; i++) {
      const d = (backDir + i) % 8;
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && traceMask[ny * width + nx]) {
        // Stop on the first repeated directed edge. Returning to the first
        // pixel alone is ambiguous at a pinch, but a second lap cancels even-odd.
        if (step > 1 && cx === startPx && cy === startPy &&
            nx === contour[1].x && ny === contour[1].y) {
          contour.pop();
          break;
        }
        cx = nx;
        cy = ny;
        backDir = (d + 4) % 8;
        found = true;
        break;
      }
    }
    if (!found) break;
  }

  if (contour.length < 3) {
    return {
      poly: [
        { x: traceMinX, y: traceMinY },
        { x: traceMaxX, y: traceMinY },
        { x: traceMaxX, y: traceMaxY },
        { x: traceMinX, y: traceMaxY }
      ],
      inverted: isInverted
    };
  }

  const simplified = simplifyContourRDP(contour, 1.8);
  return {
    poly: simplified.length >= 3 ? simplified : contour,
    inverted: isInverted
  };
}
