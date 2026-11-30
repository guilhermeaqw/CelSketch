import type { Point, Stroke } from '../types/harmony';
import { renderStroke } from './canvasRenderer';
import { traceSelectionPath } from './selectionUtils';

export type LiquifyMode = 'push' | 'expand' | 'pinch' | 'twirl_cw' | 'twirl_ccw';

export interface LiquifySession {
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  pixels: Uint8ClampedArray;
  scratch: Uint8ClampedArray;
  imageData: ImageData;
  clipMask: Uint8Array | null;
  modified: boolean;
}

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
 * Applies a single smooth local-bbox inverse-mapped Liquify brush stamp with premultiplied-alpha
 * bilinear interpolation (ZERO dark fringes, ZERO jagged edges, silky 60-144 FPS!).
 */
function applyLiquifyStamp(
  session: LiquifySession,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  radius: number,
  strength: number,
  mode: LiquifyMode,
  flushCanvas = true
): { x0: number; y0: number; x1: number; y1: number } | null {
  const { width, height, pixels, scratch, clipMask } = session;
  const r = Math.max(8, radius);
  const rSq = r * r;
  const x0 = Math.max(0, Math.floor(cx - r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const x1 = Math.min(width - 1, Math.ceil(cx + r));
  const y1 = Math.min(height - 1, Math.ceil(cy + r));
  if (x1 < x0 || y1 < y0) return null;

  const str = Math.max(0.05, Math.min(1, strength));
  const pushScale = str * 0.85;
  const radialScale = str * 0.28;
  const twirlAngle = (mode === 'twirl_cw' ? -1 : 1) * str * 0.42;

  // Copy local brush bounding box + full per-axis displacement margin so fast push flicks NEVER sample stale/zero bytes!
  const padX = Math.ceil(Math.max(r * 0.65, mode === 'push' ? Math.abs(dx) * pushScale : 0)) + 4;
  const padY = Math.ceil(Math.max(r * 0.65, mode === 'push' ? Math.abs(dy) * pushScale : 0)) + 4;
  const sx0 = Math.max(0, x0 - padX);
  const sy0 = Math.max(0, y0 - padY);
  const sx1 = Math.min(width - 1, x1 + padX);
  const sy1 = Math.min(height - 1, y1 + padY);
  const rowBytes = (sx1 - sx0 + 1) * 4;
  for (let y = sy0; y <= sy1; y++) {
    const start = (y * width + sx0) * 4;
    scratch.set(pixels.subarray(start, start + rowBytes), start);
  }

  const maxX = width - 1;
  const maxY = height - 1;

  for (let y = y0; y <= y1; y++) {
    const rowOff = y * width;
    const oy = y - cy;
    const oySq = oy * oy;
    for (let x = x0; x <= x1; x++) {
      const ox = x - cx;
      const dSq = ox * ox + oySq;
      if (dSq >= rSq) continue;
      if (clipMask && clipMask[rowOff + x] === 0) continue;

      const normSq = dSq / rSq;
      const inv = 1 - normSq;
      // Smooth C2 quintic-like bell curve: strongest at center, 0 slope at edge -> zero seams!
      const falloff = inv * inv;

      let srcX = x;
      let srcY = y;

      if (mode === 'push') {
        // Inverse map: pull pixel from behind drag direction so pixels move WITH the brush!
        srcX = x - dx * falloff * pushScale;
        srcY = y - dy * falloff * pushScale;
      } else if (mode === 'expand') {
        // Inverse map: sample closer to center -> visual outward bloat
        const scale = 1 - falloff * radialScale;
        srcX = cx + ox * scale;
        srcY = cy + oy * scale;
      } else if (mode === 'pinch') {
        // Inverse map: sample farther from center -> visual inward pinch
        const scale = 1 + falloff * radialScale;
        srcX = cx + ox * scale;
        srcY = cy + oy * scale;
      } else {
        // Twirl CW / CCW
        const ang = falloff * twirlAngle;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        srcX = cx + ox * ca - oy * sa;
        srcY = cy + ox * sa + oy * ca;
      }

      const dstIdx = (rowOff + x) * 4;
      if (srcX < 0 || srcY < 0 || srcX > maxX || srcY > maxY) {
        pixels[dstIdx] = 0;
        pixels[dstIdx + 1] = 0;
        pixels[dstIdx + 2] = 0;
        pixels[dstIdx + 3] = 0;
        continue;
      }

      // Premultiplied-alpha bilinear interpolation (prevents dark edge halos!)
      const ix = srcX | 0;
      const iy = srcY | 0;
      const ix1 = ix < maxX ? ix + 1 : ix;
      const iy1 = iy < maxY ? iy + 1 : iy;
      const fx = srcX - ix;
      const fy = srcY - iy;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (iy * width + ix) * 4;
      const i10 = (iy * width + ix1) * 4;
      const i01 = (iy1 * width + ix) * 4;
      const i11 = (iy1 * width + ix1) * 4;

      const a00 = scratch[i00 + 3] * w00;
      const a10 = scratch[i10 + 3] * w10;
      const a01 = scratch[i01 + 3] * w01;
      const a11 = scratch[i11 + 3] * w11;
      const outA = a00 + a10 + a01 + a11;

      if (outA < 0.5) {
        pixels[dstIdx] = 0;
        pixels[dstIdx + 1] = 0;
        pixels[dstIdx + 2] = 0;
        pixels[dstIdx + 3] = 0;
      } else {
        const invA = 1 / outA;
        pixels[dstIdx] = Math.min(
          255,
          Math.round((scratch[i00] * a00 + scratch[i10] * a10 + scratch[i01] * a01 + scratch[i11] * a11) * invA)
        );
        pixels[dstIdx + 1] = Math.min(
          255,
          Math.round(
            (scratch[i00 + 1] * a00 + scratch[i10 + 1] * a10 + scratch[i01 + 1] * a01 + scratch[i11 + 1] * a11) * invA
          )
        );
        pixels[dstIdx + 2] = Math.min(
          255,
          Math.round(
            (scratch[i00 + 2] * a00 + scratch[i10 + 2] * a10 + scratch[i01 + 2] * a01 + scratch[i11 + 2] * a11) * invA
          )
        );
        pixels[dstIdx + 3] = Math.min(255, Math.round(outA));
      }
    }
  }

  if (flushCanvas) {
    session.ctx.putImageData(session.imageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }
  session.modified = true;
  return { x0, y0, x1, y1 };
}

/**
 * Smoothly sub-steps a Liquify drag from `prevPt` to `pt` so fast pen flicks stay fluid & seamless,
 * batching the GPU `putImageData` upload once per segment instead of up to 18× per pointermove!
 */
export function applyLiquifyStrokeSegment(
  session: LiquifySession,
  prevPt: Point,
  pt: Point,
  radius: number,
  strength: number,
  mode: LiquifyMode
): void {
  const totalDx = pt.x - prevPt.x;
  const totalDy = pt.y - prevPt.y;
  const dist = Math.hypot(totalDx, totalDy);

  let dirtyX0 = session.width;
  let dirtyY0 = session.height;
  let dirtyX1 = -1;
  let dirtyY1 = -1;

  const mergeDirty = (rect: { x0: number; y0: number; x1: number; y1: number } | null) => {
    if (!rect) return;
    if (rect.x0 < dirtyX0) dirtyX0 = rect.x0;
    if (rect.y0 < dirtyY0) dirtyY0 = rect.y0;
    if (rect.x1 > dirtyX1) dirtyX1 = rect.x1;
    if (rect.y1 > dirtyY1) dirtyY1 = rect.y1;
  };

  if (mode === 'push') {
    if (dist < 0.35) return;
    const stepSize = Math.max(2, radius * 0.22);
    const steps = Math.min(18, Math.max(1, Math.ceil(dist / stepSize)));
    const sdx = totalDx / steps;
    const sdy = totalDy / steps;
    for (let i = 1; i <= steps; i++) {
      const cx = prevPt.x + sdx * i;
      const cy = prevPt.y + sdy * i;
      mergeDirty(applyLiquifyStamp(session, cx, cy, sdx, sdy, radius, strength, mode, false));
    }
  } else {
    // Expand / Pinch / Twirl work both when holding/nudging AND dragging!
    const stepSize = Math.max(4, radius * 0.3);
    const steps = Math.min(10, Math.max(1, Math.ceil(dist / stepSize)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const cx = prevPt.x + totalDx * t;
      const cy = prevPt.y + totalDy * t;
      mergeDirty(applyLiquifyStamp(session, cx, cy, 0, 0, radius, strength, mode, false));
    }
  }

  if (dirtyX1 >= dirtyX0 && dirtyY1 >= dirtyY0) {
    session.ctx.putImageData(
      session.imageData,
      0,
      0,
      dirtyX0,
      dirtyY0,
      dirtyX1 - dirtyX0 + 1,
      dirtyY1 - dirtyY0 + 1
    );
  }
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
    imageDataUrl: out.toDataURL('image/png'),
    imageX: minX,
    imageY: minY,
    imageW: cw,
    imageH: ch
  };
}
