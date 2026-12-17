import type { Stroke } from '../types/harmony';
import { strokeBounds } from './eligibility';
import type { Rect } from './grid';

type Draft = {
  stroke: object;
  marks: object;
  tick: number;
  width: number;
  height: number;
  dirty: Rect;
};

// Metadata only. The stage already owns the scratch surface and committed cel.
// Do not keep a layer or undo record alive after its draft is released.
const emptyCel = {};
const identities = new WeakMap<object, object>();
function identity(key: object) {
  let token = identities.get(key);
  if (!token) identities.set(key, token = {});
  return token;
}
const generation = new WeakMap<HTMLCanvasElement, Draft>();

export function invalidateDraft(canvas: HTMLCanvasElement) {
  generation.delete(canvas);
}

// Round out to device-independent document tiles. Restoring one rectangle
// avoids antialias seams and a draw call per tile along long diagonals.
export function draftTiles(stroke: Stroke, width: number, height: number, tile = 128): Rect | undefined {
  if (stroke.tool !== 'brush' ||
      (stroke.minSizeRatio ?? 0) < 0 || (stroke.minSizeRatio ?? 0) > 1) return;
  const box = strokeBounds(stroke);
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
  const cel = marks.length ? marks : emptyCel;
  if (last && last.stroke === identity(stroke) && last.marks === identity(cel) &&
      last.tick === tick && last.width === width && last.height === height) {
    // Remove the entire previous preview, even when the new path shrinks.
    const r = last.dirty;
    ctx.clearRect(r.x,r.y,r.width,r.height);
    if (marks.length) ctx.drawImage(base(),r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);
  } else {
    ctx.clearRect(0,0,width,height);
    if (marks.length) ctx.drawImage(base(),0,0);
  }
  if (dirty) {
    generation.set(canvas, {
      stroke: identity(stroke), marks: identity(cel), tick,width,height,dirty
    });
  }
}
