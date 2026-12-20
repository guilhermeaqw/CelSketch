import type { Stroke } from '../types/harmony';
import { strokeBounds } from '../tiles/eligibility.ts';

type Rect = { x: number; y: number; w: number; h: number };
const tile = 128;

function bounds(s: Stroke) {
  const ratio = s.minSizeRatio ?? 0;
  return ratio >= 0 && ratio <= 1 ? strokeBounds(s) : null;
}

// Sweep the removed rectangles by row, merging adjacent runs horizontally
// and identical consecutive runs vertically. Never allocate a document grid.
function regions(removed: ReturnType<typeof bounds>[], width: number, height: number) {
  const rows = new Map<number, [number, number][]>();
  for (const b of removed) {
    if (!b) return;
    const left = Math.max(0, Math.floor(b.x / tile) * tile);
    const top = Math.max(0, Math.floor(b.y / tile) * tile);
    const right = Math.min(width, Math.ceil((b.x + b.width) / tile) * tile);
    const bottom = Math.min(height, Math.ceil((b.y + b.height) / tile) * tile);
    if (left >= right || top >= bottom) continue;
    if ((right-left)*(bottom-top) > width*height/2 || bottom-top > 256*tile) return;
    for (let y = top; y < bottom; y += tile) {
      const row = rows.get(y) ?? [];
      row.push([left, right]);
      rows.set(y, row);
    }
  }
  const result: Rect[] = [];
  const last = new Map<number, Rect>();
  let area = 0;
  for (const y of [...rows.keys()].sort((a,b) => a-b)) {
    const row = rows.get(y)!.sort((a,b) => a[0]-b[0]);
    const h = Math.min(tile, height-y);
    for (let i = 0; i < row.length;) {
      let [x, end] = row[i++];
      while (i < row.length && row[i][0] <= end) end = Math.max(end, row[i++][1]);
      const w = end-x;
      area += w*h;
      if (area > width*height/2) return;
      const above = last.get(x);
      if (above && above.w === w && above.y+above.h === y) above.h += h;
      else {
        const rect = { x, y, w, h };
        result.push(rect);
        last.set(x, rect);
      }
    }
  }
  return result;
}

// Caller has verified the exact prefix, image revision and canvas dimensions.
// Plan the entire operation before touching pixels so a fallback is atomic.
export function restoreUndoTiles(ctx: CanvasRenderingContext2D, width: number, height: number,
  before: Stroke[], after: Stroke[], start: number, checkpoint: HTMLCanvasElement | undefined,
  paint: (ctx: CanvasRenderingContext2D, stroke: Stroke) => void) {
  // Clipping a ribbon can change antialiasing. Expand to whole intersecting
  // strokes instead, including marks that touch a newly added tile.
  const damage = before.slice(after.length).map(bounds);
  const retained = after.slice(start).map(bounds);
  if (retained.some(b => !b)) return false;
  const replay = new Set<number>();
  let rects: Rect[] | undefined;
  for (;;) {
    rects = regions(damage, width, height);
    if (!rects?.length) return false;
    const count = replay.size;
    for (let i = 0; i < retained.length; i++) {
      if (replay.has(i)) continue;
      const b = retained[i]!;
      if (rects.some(r => b.x < r.x+r.w && b.y < r.y+r.h && b.x+b.width > r.x && b.y+b.height > r.y)) {
        replay.add(i);
        damage.push(b);
      }
    }
    if (count === replay.size) break;
  }
  for (const {x,y,w,h} of rects) {
    ctx.clearRect(x,y,w,h);
    if (checkpoint) ctx.drawImage(checkpoint,x,y,w,h,x,y,w,h);
  }
  for (let i = 0; i < retained.length; i++) {
    if (replay.has(i)) paint(ctx,after[start+i]);
  }
  return true;
}
