import { followsDraft, strokeIdentity } from '../store/historyBudget';
import type { Stroke } from '../types/harmony';
import { liveBounds } from './eligibility';
import type { Rect } from './grid';

type Draft = {
  token: object;
  count: number;
  tick: number;
  width: number;
  height: number;
  dirty: Rect;
};

// Metadata only. The stage already owns the scratch surface and committed cel.
// Do not keep a layer or undo record alive after its draft is released.
const generation = new WeakMap<HTMLCanvasElement, Draft>();

export function invalidateDraft(canvas: HTMLCanvasElement) {
  generation.delete(canvas);
}

// Round out to device-independent document tiles. Restoring one rectangle
// avoids antialias seams and a draw call per tile along long diagonals.
export function draftTiles(stroke: Stroke, width: number, height: number, tile = 128): Rect | undefined {
  if ((stroke.tool !== 'brush' && stroke.tool !== 'eraser') ||
      (stroke.minSizeRatio ?? 0) < 0 || (stroke.minSizeRatio ?? 0) > 1) return;
  const box = liveBounds(stroke);
  if (!box) return;
  const pad = 4 + stroke.size;
  const x = Math.max(0, Math.floor((box.x-pad)/tile)*tile);
  const y = Math.max(0, Math.floor((box.y-pad)/tile)*tile);
  const right = Math.min(width, Math.ceil((box.x+box.width+pad)/tile)*tile);
  const bottom = Math.min(height, Math.ceil((box.y+box.height+pad)/tile)*tile);
  if (right <= x || bottom <= y || (right-x)*(bottom-y) > width*height/2) return;
  return {x,y,width:right-x,height:bottom-y};
}

export function restoreDraft(
  ctx: CanvasRenderingContext2D, stroke: Stroke, marks: Stroke[], tick: number,
  base: () => HTMLCanvasElement, eligible: boolean
) {
  const canvas = ctx.canvas;
  const {width, height} = canvas;
  const dirty = eligible && width*height >= 1024*1024 && draftTiles(stroke,width,height);
  const last = dirty && generation.get(canvas);
  invalidateDraft(canvas);
  const sameView = last && last.tick === tick && last.width === width && last.height === height;
  const sameBase = sameView && (last.token === strokeIdentity(marks) || (!last.count && !marks.length));
  // A released stroke can have a different tail from the last preview.
  // Restore both footprints only when history confirms an exact append.
  const final = marks[marks.length-1];
  const extra = sameView && marks.length === last.count+1 &&
    (!last.count || followsDraft(last.token,marks)) && draftTiles(final,width,height);
  if (sameBase || extra) {
    const r = last.dirty;
    ctx.clearRect(r.x,r.y,r.width,r.height);
    if (marks.length) ctx.drawImage(base(),r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);
    if (extra && (extra.x < r.x || extra.y < r.y || extra.x+extra.width > r.x+r.width ||
        extra.y+extra.height > r.y+r.height)) {
      const {x,y,width:w,height:h} = extra;
      ctx.clearRect(x,y,w,h);
      ctx.drawImage(base(),x,y,w,h,x,y,w,h);
    }
  } else {
    ctx.clearRect(0,0,width,height);
    if (marks.length) ctx.drawImage(base(),0,0);
  }
  if (dirty) {
    generation.set(canvas, {
      token:strokeIdentity(marks), count:marks.length, tick,width,height,dirty
    });
  }
}
