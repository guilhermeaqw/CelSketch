import { getCachedImage } from './imageCache';

export interface SmartFillResult {
  dataUrl: string;
  x: number;
  y: number;
  w: number;
  h: number;
  usedGapPx: number;
  usedFallback?: string;
}

interface MaskRegion {
  mask: Uint8Array;
  exMinX: number;
  exMinY: number;
  exMaxX: number;
  exMaxY: number;
}

export function exportCroppedMaskPng(
  region: MaskRegion,
  bw: number,
  bx0: number,
  by0: number,
  fillHex: string,
  usedGapPx: number,
  usedFallback?: string
): SmartFillResult | null {
  const { mask, exMinX: minX, exMinY: minY, exMaxX: maxX, exMaxY: maxY } = region;
  if (maxX < minX || maxY < minY) return null;
  const clean = fillHex.replace('#', '');
  const fr = parseInt(clean.substring(0, 2) || '00', 16);
  const fg = parseInt(clean.substring(2, 4) || '00', 16);
  const fb = parseInt(clean.substring(4, 6) || '00', 16);

  const outW = maxX - minX + 1;
  const outH = maxY - minY + 1;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;
  const outImg = octx.createImageData(outW, outH);
  const outData = outImg.data;

  for (let y = 0; y < outH; y++) {
    const srcRow = (minY + y) * bw + minX;
    const dstRow = y * outW;
    for (let x = 0; x < outW; x++) {
      if (mask[srcRow + x]) {
        const p = (dstRow + x) * 4;
        outData[p] = fr;
        outData[p + 1] = fg;
        outData[p + 2] = fb;
        outData[p + 3] = 255;
      }
    }
  }
  octx.putImageData(outImg, 0, 0);
  const dataUrl = outCanvas.toDataURL('image/png');
  // The cropped pixels are already ready to paint. Hand ownership to
  // the bounded crop cache until the persistent PNG finishes decoding.
  getCachedImage(dataUrl, outCanvas);
  return {
    dataUrl,
    x: bx0 + minX,
    y: by0 + minY,
    w: outW,
    h: outH,
    usedGapPx,
    usedFallback
  };
}
