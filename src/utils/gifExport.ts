import { exportImages } from './layerResolver';
import { type DrawingLayer, type PostProcessSettings } from '../types/harmony';
import { claimExportFrame } from './frameGlitch.ts';
import { createExportFrameCache, renderFrameToCanvas } from './canvasRenderer';
import { sanitizeExportName } from './exportName';
import { mapFrameToPalette, type GifPaletteScratch } from './gifPalette';

export interface GifExportProfile {
  optimization: number;
  gifW: number;
  gifH: number;
  scalePercent: number;
  maxColors: number;
  quantFormat: 'rgb565' | 'rgb444';
  ditherStrength: number;
  prequantStep: number;
  useDeltaTransparency: boolean;
  deltaTolerance: number;
  frameStep: number;
  effectiveFps: number;
  qualityLabel: string;
}

export function computeGifExportProfile(
  width: number,
  height: number,
  fps: number,
  optimization = 0
): GifExportProfile {
  const opt = Math.max(0, Math.min(100, Math.round(optimization)));

  // 0%..20%: 100% native resolution (zero downscaling!); 21%..100%: smooth scale down to 42%
  let scale = 1;
  if (opt > 20) {
    const t = (opt - 20) / 80;
    scale = 1 - t * 0.58;
    const minDimFloor = Math.min(320, Math.max(width, height));
    const minScale = minDimFloor / Math.max(1, Math.max(width, height));
    scale = Math.max(scale, minScale);
  }
  const gifW = Math.max(2, Math.round(width * scale));
  const gifH = Math.max(2, Math.round(height * scale));
  const scalePercent = Math.round(scale * 100);

  // 0%..25%: full 256 colors; 26%..100%: smoothly reduces down to 48 colors
  const maxColors =
    opt <= 25 ? 256 : Math.max(48, Math.round(256 - ((opt - 25) / 75) * 208));

  const quantFormat: 'rgb565' | 'rgb444' = opt <= 75 ? 'rgb565' : 'rgb444';

  // Smart serpentine Floyd-Steinberg dithering: silky gradients at low opt, clean flat runs at high opt
  let ditherStrength = 0;
  if (opt <= 15) ditherStrength = 0.85;
  else if (opt <= 55) ditherStrength = Number((0.85 - ((opt - 15) / 40) * 0.6).toFixed(2));

  const prequantStep = opt <= 40 ? 0 : Math.round(((opt - 40) / 60) * 12);

  // At 0% optimization: full 256-color opaque frames (zero slot sacrificed); 1%..100%: delta transparency
  const useDeltaTransparency = opt > 0;
  const deltaTolerance = opt <= 20 ? 0 : Math.round(((opt - 20) / 80) * 16);

  // Only thin frames above 80% optimization on high-FPS scenes
  const frameStep = opt >= 80 && fps >= 18 ? 2 : 1;
  const effectiveFps = Math.max(1, Math.round(fps / frameStep));

  const qualityLabel =
    opt === 0
      ? 'Qualidade Máxima (Original)'
      : opt <= 25
      ? 'Qualidade Muito Alta'
      : opt <= 55
      ? 'Balanceado'
      : opt <= 80
      ? 'Compacto'
      : 'Máxima Compressão';

  return {
    optimization: opt,
    gifW,
    gifH,
    scalePercent,
    maxColors,
    quantFormat,
    ditherStrength,
    prequantStep,
    useDeltaTransparency,
    deltaTolerance,
    frameStep,
    effectiveFps,
    qualityLabel
  };
}

export function computeGifDimensions(width: number, height: number, optimization = 0): { gifW: number; gifH: number } {
  const p = computeGifExportProfile(width, height, 24, optimization);
  return { gifW: p.gifW, gifH: p.gifH };
}

export async function exportGifAnimation(
  layers: DrawingLayer[],
  startFrame: number,
  endFrame: number,
  fps: number,
  width: number,
  height: number,
  projectName: string,
  onProgress?: (msg: string) => void,
  postProcess?: PostProcessSettings | null,
  optimization = 0
): Promise<{ canceled?: boolean; filePath?: string; error?: string; byteLength?: number }> {
  if (!window.harmonyAPI) return { canceled: true };
  const sFrame = Math.min(startFrame, endFrame);
  const eFrame = Math.max(startFrame, endFrame);

  onProgress?.('Preparando imagens...');

  const profile = computeGifExportProfile(width, height, fps, optimization);
  const { gifW, gifH, maxColors, quantFormat, ditherStrength, prequantStep, useDeltaTransparency, deltaTolerance, frameStep } = profile;

  const srcCanvas = document.createElement('canvas');
  const gifCanvas = document.createElement('canvas');
  gifCanvas.width = gifW;
  gifCanvas.height = gifH;
  const gctx = gifCanvas.getContext('2d', { willReadFrequently: true });
  if (!gctx) return { canceled: true };
  gctx.imageSmoothingEnabled = true;
  gctx.imageSmoothingQuality = 'high';

  const { GIFEncoder, quantize } = await import('gifenc');
  const gif = GIFEncoder();
  const baseDelayMs = Math.max(20, Math.round((1000 / Math.max(1, fps)) * frameStep));
  const totalPixels = gifW * gifH;

  let prevRendered: Uint8ClampedArray | null = null;
  let pendingFrame: {
    index: Uint8Array;
    palette: number[][];
    delay: number;
    transparent: boolean;
    transparentIndex: number;
  } | null = null;

  const flushPending = () => {
    if (!pendingFrame) return;
    gif.writeFrame(pendingFrame.index, gifW, gifH, {
      palette: pendingFrame.palette,
      delay: pendingFrame.delay,
      transparent: pendingFrame.transparent,
      transparentIndex: pendingFrame.transparentIndex,
      dispose: 1
    });
    pendingFrame = null;
  };

  const images=exportImages();
  // Identical consecutive frames (holds) merge by signature before any
  // render/quantize; static layers reuse their raster across moving frames.
  const cache = createExportFrameCache();
  const paletteScratch: GifPaletteScratch = {};
  let maskPool: Uint8Array | null = null;
  let duplicateStreak = 0;
  try {
    for (let f = sFrame; f <= eFrame; f += frameStep) {
      onProgress?.(`Codificando GIF frame ${f}/${eFrame} (${profile.gifW}×${profile.gifH})...`);
      if (claimExportFrame(cache, srcCanvas, layers, f, width, height, '#ffffff', true, postProcess) && pendingFrame) {
        pendingFrame.delay += baseDelayMs;
        if (++duplicateStreak % 64 === 0) await new Promise((r) => setTimeout(r, 0));
        continue;
      }
      duplicateStreak = 0;
      await images.prepareFrame(layers, f, true);
      renderFrameToCanvas(srcCanvas, layers, f, width, height, '#ffffff', true, postProcess, undefined, undefined, false, cache);
      gctx.clearRect(0, 0, gifW, gifH);
      gctx.drawImage(srcCanvas, 0, 0, gifW, gifH);
      const imgData = gctx.getImageData(0, 0, gifW, gifH);
      const data = imgData.data;

      // Clamped RGB pre-quantization (replaces gifenc.prequantize which overflowed 255 -> 256 -> 0 black!)
      if (prequantStep > 1) {
        const invStep = 1 / prequantStep;
        for (let i = 0; i < data.length; i += 4) {
          const r = Math.round(data[i] * invStep) * prequantStep;
          const g = Math.round(data[i + 1] * invStep) * prequantStep;
          const b = Math.round(data[i + 2] * invStep) * prequantStep;
          data[i] = r > 255 ? 255 : r;
          data[i + 1] = g > 255 ? 255 : g;
          data[i + 2] = b > 255 ? 255 : b;
        }
      }

      // Check against previous rendered frame: lossless duplicate-frame merge + optional delta transparency!
      let unchangedMask: Uint8Array | null = null;
      let changedCount = totalPixels;
      if (prevRendered) {
        let diffCount = 0;
        const mask = useDeltaTransparency ? (maskPool ??= new Uint8Array(totalPixels)).fill(0) : null;
        const tol = useDeltaTransparency ? deltaTolerance : 0;
        for (let i = 0; i < totalPixels; i++) {
          const p = i * 4;
          const dr = Math.abs(data[p] - prevRendered[p]);
          const dg = Math.abs(data[p + 1] - prevRendered[p + 1]);
          const db = Math.abs(data[p + 2] - prevRendered[p + 2]);
          if (dr <= tol && dg <= tol && db <= tol) {
            if (mask) mask[i] = 1;
          } else {
            diffCount++;
          }
        }
        changedCount = diffCount;
        // 100% unchanged hold frame -> merge into previous frame's delay with ZERO quality loss!
        if (changedCount === 0 && pendingFrame) {
          pendingFrame.delay += baseDelayMs;
          await new Promise((r) => setTimeout(r, 0));
          continue;
        }
        if (useDeltaTransparency && mask && changedCount < totalPixels * 0.92) {
          unchangedMask = mask;
        }
      }

      // Flush the previous frame now that we know the current frame is distinct
      flushPending();

      const useTransForThisFrame = Boolean(unchangedMask);
      const colorSlots = useTransForThisFrame ? Math.max(2, maxColors - 1) : maxColors;

      // Quantize only the changed pixels on delta frames so all palette slots serve the moving artwork!
      let quantInput: Uint8Array | Uint8ClampedArray = data;
      if (unchangedMask && changedCount > 0 && changedCount < totalPixels) {
        // Exact size on purpose: gifenc quantize reads the whole underlying
        // buffer, so a pooled subarray view would quantize stale pixels.
        const packed = new Uint8Array(changedCount * 4);
        let k = 0;
        for (let i = 0; i < totalPixels; i++) {
          if (!unchangedMask[i]) {
            const p = i * 4;
            packed[k++] = data[p];
            packed[k++] = data[p + 1];
            packed[k++] = data[p + 2];
            packed[k++] = 255;
          }
        }
        quantInput = packed;
      }

      const palette = quantize(quantInput, colorSlots, { format: quantFormat });
      let transparentIndex = -1;
      if (useTransForThisFrame) {
        transparentIndex = palette.length;
        palette.push([0, 0, 0]);
      }

      // In place: the diff already ran, mapFrameToPalette only writes changed
      // pixels, and unchanged ones must keep the previous rendered values.
      const renderedOut: Uint8ClampedArray = prevRendered ?? new Uint8ClampedArray(totalPixels * 4);
      const index = mapFrameToPalette(
        data,
        gifW,
        gifH,
        palette,
        ditherStrength,
        transparentIndex,
        unchangedMask,
        renderedOut,
        paletteScratch
      );
      prevRendered = renderedOut;

      pendingFrame = {
        index,
        palette,
        delay: baseDelayMs,
        transparent: useTransForThisFrame,
        transparentIndex: useTransForThisFrame ? transparentIndex : 0
      };
      await new Promise((r) => setTimeout(r, 0));
    }

    flushPending();
    gif.finish();
    const bytes = gif.bytes();

    const safeName = sanitizeExportName(projectName);
    const res = await window.harmonyAPI.saveBinaryFile(
      `${safeName}.gif`,
      'Animated GIF',
      ['gif'],
      bytes
    );
    return { ...res, byteLength: bytes.byteLength };
  } finally {
    cache.release();
    images.release();
    onProgress?.('');
    srcCanvas.width = 0;
    srcCanvas.height = 0;
    gifCanvas.width = 0;
    gifCanvas.height = 0;
  }
}
