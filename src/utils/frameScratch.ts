import type { DrawingLayer } from '../types/harmony';

// Shared scratch surfaces for frame compositing (layer/group/blend/mask).
// Module-level and reused: allocating these per frame leaked hundreds of
// full-resolution canvases per export.
type ScratchSlot = 'layer' | 'group' | 'blend' | 'content' | 'mask';
export const scratchCanvases: Partial<Record<ScratchSlot, HTMLCanvasElement>> = {};

export function ensureRfScratch(
  slot: ScratchSlot,
  w: number,
  h: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const c = scratchCanvases[slot] ??= document.createElement('canvas');
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext('2d');
  return ctx ? { canvas: c, ctx } : null;
}

// Sample the source directly, independent of visibility, stack order and other masks.
export type ScratchRegion = { x: number; y: number; width: number; height: number };

export function withLayerMasks<T extends DrawingLayer>(
  layers: T[],
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, layer: T, op: GlobalCompositeOperation, asMask: boolean) => boolean | void,
  // Changed document rectangle during a live segment: scratch surfaces
  // only clear/paint/composite inside it. Outside pixels are stale by
  // design and never drawn. Callers must guarantee the destination is
  // already correct outside the region.
  region?: ScratchRegion
) {
  return (ctx: CanvasRenderingContext2D, layer: T, op: GlobalCompositeOperation) => {
    const id = layer.maskLayerId;
    const source = layer.type === 'drawing' && id && id !== layer.id
      ? layers.find(l => l.id === id && l.type === 'drawing' && !l.adjustment)
      : undefined;
    if (!source) return draw(ctx, layer, op, false);

    const content = ensureRfScratch('content', width, height);
    const mask = ensureRfScratch('mask', width, height);
    if (!content || !mask) return false;
    const r = region && region.width > 0 && region.height > 0 ? region : undefined;
    const paintInto = (target: CanvasRenderingContext2D, layer: T, asMask: boolean) => {
      if (!r) return draw(target, layer, 'source-over', asMask);
      target.save();
      target.beginPath();
      target.rect(r.x, r.y, r.width, r.height);
      target.clip();
      const result = draw(target, layer, 'source-over', asMask);
      target.restore();
      return result;
    };
    if (r) content.ctx.clearRect(r.x, r.y, r.width, r.height);
    else content.ctx.clearRect(0, 0, width, height);
    if (paintInto(content.ctx, layer, false) === false) return false;
    if (r) mask.ctx.clearRect(r.x, r.y, r.width, r.height);
    else mask.ctx.clearRect(0, 0, width, height);
    paintInto(mask.ctx, source, true);
    content.ctx.save();
    content.ctx.globalCompositeOperation = 'destination-in';
    if (r) content.ctx.drawImage(mask.canvas, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height);
    else content.ctx.drawImage(mask.canvas, 0, 0);
    content.ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = op;
    if (r) ctx.drawImage(content.canvas, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height);
    else ctx.drawImage(content.canvas, 0, 0);
    ctx.restore();
    return true;
  };
}

