import { traceSelectionPath } from './selectionUtils';
import type { Point, Stroke } from '../types/harmony';
import { restoreDraftRect } from '../tiles/draftRestore';
import { fillTwoCircleCapsule, forEachRibbonCapsule } from './variableRibbon';

type Rect = { x: number; y: number; width: number; height: number };
type Radius = (pressure: number, index: number, total: number) => number;
const TILE = 256;
const BATCH = 96;

export function clipRibbon(ctx:CanvasRenderingContext2D,stroke:Stroke) {
  if (!stroke.clipPolys?.length) return;
  traceSelectionPath(ctx,stroke.clipPolys,!!stroke.clipInverted,ctx.canvas.width,ctx.canvas.height);
  ctx.clip('evenodd');
}

// The scratch stores coverage only. Keep the moving tip out of this mask:
// smoothing can retract it, and pressure ink can change even at a crossing.
// A single reusable tile combines coverage and current ink before applying
// layer opacity (or destination-out) exactly once to the restored base.
export function paintLongRibbon(
  surface: { patch?: HTMLCanvasElement }, ctx: CanvasRenderingContext2D,
  mask: CanvasRenderingContext2D, stroke: Stroke, curve: Point[], radius: Radius,
  from: number, sealed: number, rect: Rect | undefined,
  base: () => HTMLCanvasElement | null | 'opaque', ink: CanvasPattern | string | import('./pressureInk').RibbonInkField, view?: DOMMatrix
) {
  if (!surface.patch) {
    surface.patch = document.createElement('canvas');
    surface.patch.width = surface.patch.height = TILE;
  }
  const tile = surface.patch.getContext('2d');
  if (!tile || tile.isContextLost?.()) return 0;
  if (!sealed || sealed > from) {
    mask.resetTransform();
    mask.clearRect(0, 0, mask.canvas.width, mask.canvas.height);
    mask.fillStyle = '#000';
    sealed = 1;
  }
  // Batch the stable portion to keep joins in one fill. The remaining
  // mutable path is at most one batch plus the smoothing tail and new input.
  if (from - sealed >= BATCH) {
    const path = new Path2D();
    for (let i = sealed; i < from; i++) {
      const a = curve[i-1], b = curve[i];
      fillTwoCircleCapsule(path, a.x, a.y, Math.fround(radius(a.pressure ?? 1, i-1, curve.length)),
        b.x, b.y, Math.fround(radius(b.pressure ?? 1, i, curve.length)), true);
    }
    if(view)mask.setTransform(view);
    mask.fill(path);
    if(view)mask.resetTransform();
    sealed = from;
  }
  if (!rect) return sealed;
  const tip = new Path2D();
  forEachRibbonCapsule(curve, sealed, radius, (x, y, r, u, v, s) =>
    fillTwoCircleCapsule(tip, x, y, r, u, v, s, true));
  restoreDraftRect(ctx, rect, base());
  ctx.save();
  if(!view) clipRibbon(ctx,stroke);
  ctx.globalAlpha = stroke.opacity;
  ctx.globalCompositeOperation = stroke.tool === 'eraser'
    ? 'destination-out' : stroke.alphaLock ? 'source-atop' : 'source-over';
  for (let y = rect.y; y < rect.y + rect.height; y += TILE) {
    for (let x = rect.x; x < rect.x + rect.width; x += TILE) {
      const w = Math.min(TILE, rect.x + rect.width - x);
      const h = Math.min(TILE, rect.y + rect.height - y);
      tile.save();
      tile.clearRect(0, 0, w, h);
      tile.drawImage(mask.canvas, x, y, w, h, 0, 0, w, h);
      tile.translate(-x, -y);
      if(view){ tile.save(); tile.transform(view.a,view.b,view.c,view.d,view.e,view.f); }
      tile.fill(tip);
      if(view)tile.restore();
      tile.globalCompositeOperation = 'source-in';
      if(typeof ink==='object' && 'scale' in ink){
        const s=ink.scale;
        tile.drawImage(ink.canvas!,x*s,y*s,w*s,h*s,x,y,w,h);
      }else{
        tile.fillStyle = ink;
        tile.fillRect(x, y, w, h);
      }
      tile.restore();
      ctx.drawImage(tile.canvas, 0, 0, w, h, x, y, w, h);
    }
  }
  ctx.restore();
  return sealed;
}
