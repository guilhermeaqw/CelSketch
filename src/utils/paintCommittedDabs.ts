import type { Stroke } from '../types/harmony';
import { getSketchScratch } from './brushSurfaces';
import { createLiveDabState } from './dabSpacing';
import { renderIncrementalDabsWithState } from './liveBrush';

export function paintCommittedDabs(
  ctx: CanvasRenderingContext2D, stroke: Stroke, tipColor: string, baseOp: number
) {
  const { points: pts, preset } = stroke;
  const needsScratch = (preset === 'csp_line' || preset === 'sai_binary') && baseOp < 0.99;
  if (needsScratch) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    const pad = Math.ceil(stroke.size * 2.2) + 8;
    const bx = Math.floor(minX - pad);
    const by = Math.floor(minY - pad);
    const bw = Math.max(4, Math.ceil(maxX - minX + pad * 2));
    const bh = Math.max(4, Math.ceil(maxY - minY + pad * 2));
    const scratch = bw <= 3072 && bh <= 3072 ? getSketchScratch(bw, bh) : null;
    if (scratch) {
      const sctx = scratch.ctx;
      sctx.clearRect(0, 0, bw, bh);
      sctx.save();
      sctx.translate(-bx, -by);
      renderIncrementalDabsWithState(sctx, stroke, createLiveDabState(), tipColor, 1, true, true);
      sctx.restore();
      if (preset === 'sai_binary') ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = baseOp;
      ctx.drawImage(scratch.canvas, 0, 0, bw, bh, bx, by, bw, bh);
      return;
    }
  }
  renderIncrementalDabsWithState(ctx, stroke, createLiveDabState(), tipColor, baseOp, false, true);
}
