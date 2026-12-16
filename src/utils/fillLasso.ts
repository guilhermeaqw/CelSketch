import type { Point } from '../types/harmony';

export function prepareFillLasso(
  lassoPoly: Point[] | null,
  width: number,
  height: number,
  closeGapPx: number,
  expandPx: number,
  autoRescueGap: boolean
) {
  const fullFrameMode = !lassoPoly || lassoPoly.length < 3;

  // Pad generously so Chamfer closing & exterior sea have clean room even at max rescue gap (42px)
  const maxPossibleGap = autoRescueGap ? Math.max(closeGapPx, 42) : closeGapPx;
  const pad = Math.ceil(maxPossibleGap / 2) + Math.max(2, expandPx) + 4;
  let bx0 = 0;
  let by0 = 0;
  let bx1 = width - 1;
  let by1 = height - 1;
  if (!fullFrameMode && lassoPoly) {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (const p of lassoPoly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (maxX - minX < 3 || maxY - minY < 3) {
      return { error: 'Desenhe um laço maior em volta da área que deseja preencher.' };
    }
    bx0 = Math.max(0, Math.floor(minX) - pad);
    by0 = Math.max(0, Math.floor(minY) - pad);
    bx1 = Math.min(width - 1, Math.ceil(maxX) + pad);
    by1 = Math.min(height - 1, Math.ceil(maxY) + pad);
  }
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;
  const localTotal = bw * bh;

  // Rasterize lasso region mask
  const inLasso = new Uint8Array(localTotal);
  let lassoArea = localTotal;
  if (fullFrameMode) {
    inLasso.fill(1);
  } else if (lassoPoly) {
    const lc = document.createElement('canvas');
    lc.width = bw;
    lc.height = bh;
    const lctx = lc.getContext('2d', { willReadFrequently: true });
    if (!lctx) return { error: 'Erro ao criar máscara do laço.' };
    lctx.fillStyle = '#fff';
    lctx.beginPath();
    lctx.moveTo(lassoPoly[0].x - bx0, lassoPoly[0].y - by0);
    for (let i = 1; i < lassoPoly.length; i++) {
      lctx.lineTo(lassoPoly[i].x - bx0, lassoPoly[i].y - by0);
    }
    lctx.closePath();
    lctx.fill('evenodd');
    const ld = lctx.getImageData(0, 0, bw, bh).data;
    lassoArea = 0;
    for (let i = 0; i < localTotal; i++) {
      if (ld[i * 4 + 3] > 127) {
        inLasso[i] = 1;
        lassoArea++;
      }
    }
    if (lassoArea < 12) {
      return { error: 'Área circulada muito pequena.' };
    }
  }

  return { bx0, by0, bw, bh, inLasso, fullFrameMode, lassoArea };
}
