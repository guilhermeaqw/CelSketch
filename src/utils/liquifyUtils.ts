import { getCachedImage } from './layerResolver';
import type { Point, Stroke } from '../types/harmony';
import { renderStroke } from './canvasRenderer';
import { traceSelectionPath } from './selectionUtils';
import type { LiquifySession } from './liquifyBrush';

export { applyLiquifyStrokeSegment } from './liquifyBrush';
export type { LiquifyMode, LiquifySession } from './liquifyBrush';

/**
 * Starts a pixel-accurate Liquify session by rasterizing the active layer's current frame
 * (works seamlessly on brush strokes, fills, Paint Bucket, merged layers, PSDs, shapes & text!).
 */
export function createLiquifySession(
  strokes: Stroke[],
  width: number,
  height: number,
  clipPolys?: Point[][] | null,
  clipInverted = false
): LiquifySession | null {
  if (width <= 0 || height <= 0 || strokes.length === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);
  for (const st of strokes) {
    renderStroke(ctx, st);
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  const pixels = imageData.data;
  const scratch = new Uint8ClampedArray(pixels.length);

  let clipMask: Uint8Array | null = null;
  if (clipPolys && clipPolys.length > 0) {
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = width;
    maskCanvas.height = height;
    const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
    if (mctx) {
      traceSelectionPath(mctx, clipPolys, clipInverted, width, height);
      mctx.fillStyle = '#ffffff';
      mctx.fill('evenodd');
      const mData = mctx.getImageData(0, 0, width, height).data;
      clipMask = new Uint8Array(width * height);
      for (let i = 0, p = 3; i < clipMask.length; i++, p += 4) {
        clipMask[i] = mData[p] > 127 ? 1 : 0;
      }
    }
  }

  return {
    width,
    height,
    canvas,
    ctx,
    pixels,
    scratch,
    imageData,
    clipMask,
    modified: false
  };
}

/**
 * Exports the warped Liquify session as a tightly cropped PNG image stroke (minimal RAM & file size!).
 */
export function commitLiquifySessionToStroke(session: LiquifySession, artLayer: 'LA' | 'CA' = 'LA'): Stroke | null {
  const { width, height, pixels, canvas } = session;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (pixels[(row + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const octx = out.getContext('2d');
  if (!octx) return null;
  octx.drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch);

  const imageDataUrl = out.toDataURL('image/png');
  // Keep pixels drawable during PNG decode, including on the next press.
  getCachedImage(imageDataUrl, out, true);
  return {
    id: `st-liq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tool: 'image',
    artLayer,
    swatchId: 'sw-black',
    color: '#ffffff',
    size: 1,
    opacity: 1,
    smoothing: 0,
    points: [{ x: minX, y: minY }],
    imageDataUrl,
    imageX: minX,
    imageY: minY,
    imageW: cw,
    imageH: ch
  };
}
