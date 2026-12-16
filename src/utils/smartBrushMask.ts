import type { Point } from '../types/harmony';
import { floodOutsideSea } from './smartFillBarriers';

export function sampleBrushSeeds(brushPoints: Point[], width: number, height: number) {
  // Sample dense points every 4px along the brush path
  const seeds: Array<[number, number]> = [];
  const pushSeed = (px: number, py: number) => {
    const x = Math.max(0, Math.min(width - 1, Math.round(px)));
    const y = Math.max(0, Math.min(height - 1, Math.round(py)));
    seeds.push([x, y]);
  };
  pushSeed(brushPoints[0].x, brushPoints[0].y);
  for (let i = 1; i < brushPoints.length; i++) {
    const a = brushPoints[i - 1];
    const b = brushPoints[i];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / 4));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      pushSeed(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    }
  }
  return seeds;
}

export function buildBrushMask(
  closedBarrier: Uint8Array, clipMask: Uint8Array | null, seeds: Array<[number, number]>,
  width: number, height: number, expandPx: number
) {
  const total = width * height;
  // Compute exterior background sea from 4 corners so swiping outside the character NEVER floods the background!
  const outside = floodOutsideSea(closedBarrier, null, width, height, true);

  let mask = new Uint8Array(total);
  let filledCount = 0;
  let fMinX = width;
  let fMinY = height;
  let fMaxX = -1;
  let fMaxY = -1;
  const stack: number[] = [];

  for (const [sx, sy] of seeds) {
    const sIdx = sy * width + sx;
    if (mask[sIdx] || outside[sIdx] || closedBarrier[sIdx] !== 0) continue;
    if (clipMask && !clipMask[sIdx]) continue;
    mask[sIdx] = 1;
    stack.push(sx, sy);

    while (stack.length > 0) {
      const y = stack.pop()!;
      const x = stack.pop()!;
      let lx = x;
      while (
        lx > 0 &&
        !mask[y * width + lx - 1] &&
        !outside[y * width + lx - 1] &&
        closedBarrier[y * width + lx - 1] === 0 &&
        (!clipMask || clipMask[y * width + lx - 1])
      ) {
        lx--;
        mask[y * width + lx] = 1;
      }
      let rx = x;
      while (
        rx < width - 1 &&
        !mask[y * width + rx + 1] &&
        !outside[y * width + rx + 1] &&
        closedBarrier[y * width + rx + 1] === 0 &&
        (!clipMask || clipMask[y * width + rx + 1])
      ) {
        rx++;
        mask[y * width + rx] = 1;
      }
      filledCount += rx - lx + 1;
      if (lx < fMinX) fMinX = lx;
      if (rx > fMaxX) fMaxX = rx;
      if (y < fMinY) fMinY = y;
      if (y > fMaxY) fMaxY = y;

      let spanUp = false;
      let spanDn = false;
      for (let cx = lx; cx <= rx; cx++) {
        if (y > 0) {
          const up = (y - 1) * width + cx;
          const ok = !mask[up] && !outside[up] && closedBarrier[up] === 0 && (!clipMask || clipMask[up]);
          if (!spanUp && ok) {
            mask[up] = 1;
            stack.push(cx, y - 1);
            spanUp = true;
          } else if (spanUp && !ok) {
            spanUp = false;
          }
        }
        if (y < height - 1) {
          const dn = (y + 1) * width + cx;
          const ok = !mask[dn] && !outside[dn] && closedBarrier[dn] === 0 && (!clipMask || clipMask[dn]);
          if (!spanDn && ok) {
            mask[dn] = 1;
            stack.push(cx, y + 1);
            spanDn = true;
          } else if (spanDn && !ok) {
            spanDn = false;
          }
        }
      }
    }
  }

  if (filledCount === 0 || fMaxX < fMinX || fMaxY < fMinY) return null;

  // Anti-halo edge expansion clamped strictly to `!outside` (tucks cleanly under anti-aliased lineart with ZERO bleed!)
  const effectiveExpand = Math.max(2, expandPx);
  const exMinX = Math.max(0, fMinX - effectiveExpand);
  const exMinY = Math.max(0, fMinY - effectiveExpand);
  const exMaxX = Math.min(width - 1, fMaxX + effectiveExpand);
  const exMaxY = Math.min(height - 1, fMaxY + effectiveExpand);

  for (let pass = 0; pass < effectiveExpand; pass++) {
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
  return { mask, exMinX, exMinY, exMaxX, exMaxY };
}
