import { followsDraft, strokeIdentity } from '../store/historyBudget';
import type { Stroke } from '../types/harmony';
import { isSmudge } from '../utils/brushCatalog';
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
  draftPoints?: Stroke['points'];
  draftCount?: number;
  draftTail?: Stroke['points'][number];
  draftSmoothing?: number;
  draftSize?: number;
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
  ctx: CanvasRenderingContext2D, rect: Rect, base: HTMLCanvasElement | null | 'opaque'
) {
  if (base === 'opaque') {
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.restore();
    return;
  }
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
  // Fallback brushes have no liveBounds; track the full footprint so a
  // later segment restore can still fall back to restoring everything.
  const dirty = eligible && width*height >= 1024*1024 &&
    (draftTiles(stroke,width,height,128,view) || (!view && {x:0,y:0,width,height}));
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
      viewKey:view?.key, token:strokeIdentity(marks), count:marks.length, tick,width,height,dirty,patch,
      draftPoints:stroke.points, draftCount:stroke.points.length,
      draftTail:stroke.points[stroke.points.length-1],
      draftSmoothing:stroke.smoothing, draftSize:stroke.size
    });
  }
}

// Fallback-brush segment restore: the layer buffer already holds base +
// draft from the previous frame and dab placement is anchored at the
// stroke start, so only the new segment rectangle needs the base back
// before the caller re-renders the draft clipped to it. Returns the
// rectangle, or undefined when anything but an append happened (caller
// then does the full restoreDraft path).
export function segmentDraft(
  ctx: CanvasRenderingContext2D, stroke: Stroke, marks: Stroke[], tick: number,
  base: () => HTMLCanvasElement
): Rect | undefined {
  const canvas = ctx.canvas;
  const {width, height} = canvas;
  const last = generation.get(canvas);
  // Smudge/blur reads the buffer it paints and modulated stamps offset
  // dabs beyond the pad. Ribbon presets normally take the append painter;
  // when it refuses (smoothEdges off, selection clip, huge canvas) they
  // land here, and segment restore still beats a full-stroke redraw:
  // the curve only changes near the tail, inside the pad.
  const preset = stroke.preset;
  if (!last || last.viewKey || last.tick !== tick || last.width !== width || last.height !== height ||
      !preset ||
      isSmudge(preset) ||
      (preset === 'blur_soft' && stroke.tool !== 'eraser') ||
      stroke.mirroredStampWidth || stroke.extraPolys?.length ||
      stroke.pressureMapping?.shapeCode || stroke.pressureMapping?.stamp?.modulation)
    return;
  const sameBase = last.token === strokeIdentity(marks) || (!last.count && !marks.length);
  const points = stroke.points;
  if (!sameBase || last.draftPoints !== points || !last.draftCount ||
      last.draftCount > points.length || points[last.draftCount-1] !== last.draftTail ||
      last.draftSmoothing !== stroke.smoothing || last.draftSize !== stroke.size)
    return;
  let minX=Infinity, minY=Infinity, maxX=-Infinity, maxY=-Infinity;
  for (let i=Math.max(0,last.draftCount-2); i<points.length; i++) {
    const p=points[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    if (p.x<minX)minX=p.x;
    if (p.y<minY)minY=p.y;
    if (p.x>maxX)maxX=p.x;
    if (p.y>maxY)maxY=p.y;
  }
  if (minX===Infinity) return;
  const pad = stroke.size*2+16;
  const rect = tileRect(
    {x:minX-pad,y:minY-pad,width:maxX-minX+pad*2,height:maxY-minY+pad*2},
    width,height,128);
  if (!rect || rect.width*rect.height > width*height/2) return;
  restoreDraftRect(ctx, rect, marks.length ? base() : null);
  const dirty = {
    x:Math.min(last.dirty.x,rect.x), y:Math.min(last.dirty.y,rect.y),
    width:Math.max(last.dirty.x+last.dirty.width,rect.x+rect.width)-Math.min(last.dirty.x,rect.x),
    height:Math.max(last.dirty.y+last.dirty.height,rect.y+rect.height)-Math.min(last.dirty.y,rect.y)
  };
  generation.set(canvas, {
    ...last, dirty, patch:undefined,
    draftCount:points.length, draftTail:points[points.length-1]
  });
  return rect;
}
