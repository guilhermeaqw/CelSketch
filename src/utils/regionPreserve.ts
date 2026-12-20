import type { Rect } from '../tiles/grid';

// Save the work rectangle of a retained surface before a regional pass
// overwrites it with raw composition, then restore only the ring
// (work minus out) afterwards. The ring keeps the previous processed
// pixels, which are still exact there: the changed ink is farther than
// one halo away. The scratch is sized to the work rect, never the canvas.
let scratch: HTMLCanvasElement | undefined;

export function preserveRegion(canvas: HTMLCanvasElement, work: Rect, out: Rect) {
  const saved = scratch ??= document.createElement('canvas');
  if (saved.width !== work.width) saved.width = work.width;
  if (saved.height !== work.height) saved.height = work.height;
  const sctx = saved.getContext('2d');
  if (!sctx || sctx.isContextLost?.()) return;
  sctx.globalCompositeOperation = 'copy';
  sctx.drawImage(canvas, work.x, work.y, work.width, work.height, 0, 0, work.width, work.height);
  return () => {
    const ctx = canvas.getContext('2d');
    if (!ctx || ctx.isContextLost?.()) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // Four strips around out; clear first so alpha replaces exactly.
    const strips: Rect[] = [
      { x: work.x, y: work.y, width: work.width, height: out.y - work.y },
      { x: work.x, y: out.y + out.height, width: work.width, height: work.y + work.height - out.y - out.height },
      { x: work.x, y: out.y, width: out.x - work.x, height: out.height },
      { x: out.x + out.width, y: out.y, width: work.x + work.width - out.x - out.width, height: out.height }
    ];
    for (const r of strips) {
      if (!(r.width > 0 && r.height > 0)) continue;
      ctx.clearRect(r.x, r.y, r.width, r.height);
      ctx.drawImage(saved, r.x - work.x, r.y - work.y, r.width, r.height, r.x, r.y, r.width, r.height);
    }
    ctx.restore();
  };
}

// Copy a finished pass back onto its target. With a rect, only that
// rectangle is replaced (clear first so alpha is exact); without one,
// the legacy full-canvas copy restores everything.
export function copyBackRegion(target: HTMLCanvasElement, source: HTMLCanvasElement, rect?: Rect) {
  const ctx = target.getContext('2d');
  if (!ctx) return false;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (rect) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(rect.x, rect.y, rect.width, rect.height);
    ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, rect.x, rect.y, rect.width, rect.height);
  } else {
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(source, 0, 0);
  }
  ctx.restore();
  return true;
}
