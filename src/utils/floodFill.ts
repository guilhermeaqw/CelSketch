import type { DrawingLayer, Point } from '../types/harmony';
import { getEffectiveFrameStrokes } from './layerResolver';
import { renderFrameToCanvas } from './canvasRenderer';
import { renderSingleLayerToCtx, buildClipMaskLocal } from './fillRaster';
import { buildWandMask } from './magicWandMask';
import { traceWandContour } from './magicWandContour';
import { buildBucketMask } from './bucketMask';

// Owned by one stage for one immutable reference revision. Larger frames use the uncached path.
const MIB = 1024 * 1024;
export type BucketRaster = { eco: boolean; pixels?: Uint8ClampedArray };

/**
 * Fast pixel-accurate Scanline Flood Fill (Paint Bucket)
 * Supports active-layer-only OR all-layers reference, tolerance, and edge expansion (anti-halo).
 */
export function performFloodFill(
  layers: DrawingLayer[],
  activeLayerId: string,
  reference: string,
  frame: number,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillHex: string,
  tolerance = 32,
  expandPx = 1,
  closeGapPx = 0,
  clipPolys?: Point[][] | Point[] | null,
  clipInverted = false,
  raster?: BucketRaster
): { canvas: HTMLCanvasElement; x: number; y: number; w: number; h: number } | null {
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const specificLayer =
    reference !== 'all' && reference !== 'active' && reference !== 'other'
      ? layers.find((l) => l.id === reference && l.type === 'drawing') || null
      : null;

  const isSingleLayerMode = reference === 'active' || Boolean(specificLayer);
  const singleLayerObj = specificLayer || (reference === 'active' ? layers.find((l) => l.id === activeLayerId) || null : null);

  // Blank drawing cels have no barriers, even with gap closing enabled.
  if (isSingleLayerMode && !clipPolys?.length && tolerance >= 0 &&
      (!singleLayerObj || !getEffectiveFrameStrokes(singleLayerObj, frame).length) &&
      /^#[0-9a-f]{6}$/i.test(fillHex)) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = fillHex;
    ctx.fillRect(0, 0, width, height);
    return { canvas, x: 0, y: 0, w: width, h: height };
  }

  // Optional selection polygon clipping mask (supports single poly, multi-island polys, holes & inverted!)
  const clipMask = buildClipMaskLocal(clipPolys, clipInverted, width, height, 0, 0, width, height);
  if (clipMask && !clipMask[sy * width + sx]) return null;

  let srcData = raster?.pixels;
  if (!srcData) {
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = width;
    srcCanvas.height = height;
    try {
      const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
      if (!sctx) return null;
      if (isSingleLayerMode) {
        renderSingleLayerToCtx(sctx, singleLayerObj ?? undefined, frame, width, height);
      } else {
        const target = reference === 'other' ? layers.filter(l => l.id !== activeLayerId) : layers;
        renderFrameToCanvas(srcCanvas, target, frame, width, height, null, false);
      }
      srcData = sctx.getImageData(0, 0, width, height).data;
      if (raster && document.fonts?.status !== 'loading' && srcData.byteLength <= (raster.eco ? 8 : 32) * MIB) {
        raster.pixels = srcData;
      }
    } finally {
      srcCanvas.width = srcCanvas.height = 0;
    }
  }
  const startIdx = (sy * width + sx) * 4;
  const sr = srcData[startIdx];
  const sg = srcData[startIdx + 1];
  const sb = srcData[startIdx + 2];
  const sa = srcData[startIdx + 3];

  const clean = fillHex.replace('#', '');
  const fr = parseInt(clean.substring(0, 2) || '00', 16);
  const fg = parseInt(clean.substring(2, 4) || '00', 16);
  const fb = parseInt(clean.substring(4, 6) || '00', 16);

  // Skip redundant no-op fill if clicked pixel on active layer is already identical opaque fill color
  if (
    reference === 'active' &&
    sa >= 250 &&
    Math.abs(sr - fr) <= 2 &&
    Math.abs(sg - fg) <= 2 &&
    Math.abs(sb - fb) <= 2
  ) {
    return null;
  }

  const region = buildBucketMask(
    srcData, width, height, sx, sy, { sr, sg, sb, sa }, tolerance, expandPx, closeGapPx, clipMask
  );
  if (!region) return null;
  const { visited, filledCount, exMinX, exMinY, bw, bh } = region;

  // Export ONLY the tight cropped bounding box (saves ~95% RAM & file size!)
  const outCanvas = document.createElement('canvas');
  outCanvas.width = bw;
  outCanvas.height = bh;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;
  const outImg = octx.createImageData(bw, bh);
  const outData = outImg.data;

  // Read the packed color in native byte order, sharing the ImageData buffer.
  const pixels = new Uint32Array(outData.buffer, outData.byteOffset, outData.length / 4);
  outData[0] = fr;
  outData[1] = fg;
  outData[2] = fb;
  outData[3] = 255;
  const color = pixels[0];
  if (filledCount === pixels.length) {
    pixels.fill(color);
  } else {
    for (let y = 0, dst = 0; y < bh; y++) {
      const srcRow = (exMinY + y) * width + exMinX;
      for (let x = 0; x < bw; x++) {
        pixels[dst++] = visited[srcRow + x] ? color : 0;
      }
    }
  }

  octx.putImageData(outImg, 0, 0);
  return {
    canvas: outCanvas,
    x: exMinX,
    y: exMinY,
    w: bw,
    h: bh
  };
}

/**
 * Magic Wand (Varinha Mágica): Flood-fills with Reference, Tolerance, Close Gap & Expand,
 * then traces the outer boundary contour into a clean simplified Point[] selection polygon.
 */
export function performMagicWandPolygon(
  layers: DrawingLayer[],
  activeLayerId: string,
  reference: string,
  frame: number,
  width: number,
  height: number,
  startX: number,
  startY: number,
  tolerance = 32,
  expandPx = 1,
  closeGapPx = 4
): { poly: Point[]; inverted: boolean } | null {
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const specificLayer =
    reference !== 'all' && reference !== 'active' && reference !== 'other'
      ? layers.find((l) => l.id === reference && l.type === 'drawing') || null
      : null;

  // If active layer is blank and reference is 'active', automatically fall back to 'all' visible layers
  const activeObj = layers.find((l) => l.id === activeLayerId);
  const activeHasStrokes = activeObj ? getEffectiveFrameStrokes(activeObj, frame).length > 0 : false;
  const effectiveRef = specificLayer
    ? reference
    : reference === 'active' && !activeHasStrokes
      ? 'all'
      : reference;

  const isSingle = Boolean(specificLayer) || effectiveRef === 'active';
  const targetLayers = specificLayer
    ? [specificLayer]
    : effectiveRef === 'active'
      ? layers.filter((l) => l.id === activeLayerId)
      : effectiveRef === 'other'
        ? layers.filter((l) => l.id !== activeLayerId)
        : layers;
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;

  if (!isSingle) {
    renderFrameToCanvas(srcCanvas, targetLayers, frame, width, height, null, false);
  } else {
    renderSingleLayerToCtx(sctx, targetLayers[0], frame, width, height);
  }

  const srcData = sctx.getImageData(0, 0, width, height).data;
  const region = buildWandMask(srcData, width, height, sx, sy, tolerance, expandPx, closeGapPx);
  if (!region) return null;
  const { mask, exMinX, exMinY, exMaxX, exMaxY } = region;
  return traceWandContour(mask, width, height, exMinX, exMinY, exMaxX, exMaxY);
}
