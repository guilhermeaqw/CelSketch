import { followsDraft, strokeIdentity } from '../store/historyBudget';
import type { Stroke } from '../types/harmony';
import { liveBounds } from './eligibility';
import type { Rect } from './grid';

type View = { key: string; matrix: DOMMatrix };

type Draft = {
  viewKey?: string;
  token: object;
  count: number;
  tick: number;
  width: number;
  height: number;
  dirty: Rect;
  patch?: HTMLCanvasElement;
};

// At most one small background patch per stage scratch surface.
// Do not keep a layer or undo record alive after its draft is released.
const generation = new WeakMap<HTMLCanvasElement, Draft>();

export function invalidateDraft(canvas: HTMLCanvasElement) {
  generation.delete(canvas);
}

// Round out to device-independent document tiles. Restoring one rectangle
// avoids antialias seams and a draw call per tile along long diagonals.
export function draftTiles(stroke: Stroke, width: number, height: number, tile = 128, view?: View): Rect | undefined {
  if ((stroke.tool !== 'brush' && stroke.tool !== 'eraser') ||
      (stroke.minSizeRatio ?? 0) < 0 || (stroke.minSizeRatio ?? 0) > 1) return;
  const box = liveBounds(stroke);
  if (!box) return;
  let pad = 4 + stroke.size;
  if (view) {
    const {a,b,c,d,e,f} = view.matrix;
    // Below 20% the stroke renderer may resample the path. Keep a full
    // restore there and for rotated or flipped views.
    if (b || c || !(a >= .2 && a < 1 && d === a) || !Number.isFinite(e+f)) return;
    box.x = box.x*a + e;
    box.y = box.y*d + f;
    box.width *= a;
    box.height *= d;
    pad = pad*a + 4;
  }
  const rect = tileRect(
    {x:box.x-pad, y:box.y-pad, width:box.width+pad*2, height:box.height+pad*2},
    width, height, tile);
  if (!rect || rect.width*rect.height > width*height/2) return;
  return rect;
}

// Round a bounds box out to whole tiles, clamped to the surface. Tile-aligned
// edges keep segment restores free of antialias seams.
export function tileRect(bounds: Rect, width: number, height: number, tile = 128): Rect | undefined {
  const x = Math.max(0, Math.floor(bounds.x/tile)*tile);
  const y = Math.max(0, Math.floor(bounds.y/tile)*tile);
  const right = Math.min(width, Math.ceil((bounds.x+bounds.width)/tile)*tile);
  const bottom = Math.min(height, Math.ceil((bounds.y+bounds.height)/tile)*tile);
  if (right <= x || bottom <= y) return;
  return {x,y,width:right-x,height:bottom-y};
}

// Restore the committed base inside one rectangle, ready for an append-only
// painter to composite only the changed segment over it.
export function restoreDraftRect(
  ctx: CanvasRenderingContext2D, rect: Rect, base: HTMLCanvasElement | null
) {
  ctx.clearRect(rect.x, rect.y, rect.width, rect.height);
  if (base) ctx.drawImage(base, rect.x, rect.y, rect.width, rect.height,
    rect.x, rect.y, rect.width, rect.height);
}

export function restoreDraft(
  ctx: CanvasRenderingContext2D, stroke: Stroke, marks: Stroke[], tick: number,
  base: () => HTMLCanvasElement, eligible: boolean, retainPatch = false, view?: View
) {
  const canvas = ctx.canvas;
  const {width, height} = canvas;
  const dirty = eligible && width*height >= 1024*1024 && draftTiles(stroke,width,height,128,view);
  const last = dirty && generation.get(canvas);
  invalidateDraft(canvas);
  const sameView = last && last.viewKey === view?.key && last.tick === tick && last.width === width && last.height === height;
  const sameBase = sameView && (last.token === strokeIdentity(marks) || (!last.count && !marks.length));
  // A released stroke can have a different tail from the last preview.
  // Restore both footprints only when history confirms an exact append.
  const final = marks[marks.length-1];
  const extra = sameView && marks.length === last.count+1 &&
    (!last.count || followsDraft(last.token,marks)) && draftTiles(final,width,height,128,view);
  let patch = sameBase && retainPatch ? last.patch : undefined;
  if (patch && patch.getContext('2d')?.isContextLost?.()) patch = undefined;
  if (sameBase || extra) {
    const r = last.dirty;
    ctx.clearRect(r.x,r.y,r.width,r.height);
    if (patch) ctx.drawImage(patch,r.x,r.y);
    else if (marks.length) ctx.drawImage(base(),r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);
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
    // After restoration the scratch contains the committed cel. Capture before
    // painting, including newly covered tiles, without touching the layer LRU.
    const {x,y,width:w,height:h} = dirty;
    if (!marks.length || w*h > 1024*1024) patch = undefined;
    else if (retainPatch && (!patch || !last || last.dirty.x !== x || last.dirty.y !== y ||
        patch.width !== w || patch.height !== h)) {
      if (!patch) {
        patch = document.createElement('canvas');
        patch.addEventListener('contextrestored', () => {
          if (generation.get(canvas)?.patch === patch) invalidateDraft(canvas);
        });
      }
      // Avoid a transient wide-by-tall allocation when the footprint changes.
      patch.width = 0;
      patch.height = h;
      patch.width = w;
      const background = patch.getContext('2d');
      if (background && !background.isContextLost?.()) {
        background.drawImage(canvas,x,y,w,h,0,0,w,h);
      } else patch = undefined;
    }
    generation.set(canvas, {
      viewKey:view?.key, token:strokeIdentity(marks), count:marks.length, tick,width,height,dirty,patch
    });
  }
}
