import { withPngDensity } from './pngDensity';
import { exportImages } from './layerResolver';
import { DrawingLayer, PostProcessSettings } from '../types/harmony';
import { renderFrameToCanvas } from './canvasRenderer';

function sanitizeExportName(name: string): string {
  const cleaned = (name || 'CelSketch').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || 'CelSketch';
}

export function pickSupportedVideoCodec(webmOnly=false): { mimeType: string; ext: 'mp4' | 'webm'; label: string } {
  const candidates: { mimeType: string; ext: 'mp4' | 'webm'; label: string }[] = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4', label: 'MP4 Video' },
    { mimeType: 'video/mp4', ext: 'mp4', label: 'MP4 Video' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm', label: 'WebM Video' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm', label: 'WebM Video' },
    { mimeType: 'video/webm', ext: 'webm', label: 'WebM Video' }
  ];
  for (const c of candidates) {
    if(webmOnly && c.ext!=='webm')continue;
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', ext: 'webm', label: 'WebM Video' };
}

export async function exportPngSequence(
  layers: DrawingLayer[],
  startFrame: number,
  endFrame: number,
  width: number,
  height: number,
  projectName: string,
  onProgress?: (msg: string) => void,
  transparentBg:boolean | ((frame:number)=>string|null) = false,
  postProcess?: PostProcessSettings | null,
  dpi = 96
): Promise<{ canceled?: boolean; dirPath?: string; count?: number; error?: string }> {
  if (!window.harmonyAPI) return { canceled: true };
  const sFrame = Math.min(startFrame, endFrame);
  const eFrame = Math.max(startFrame, endFrame);
  const pick = await window.harmonyAPI.pickDirectory('Selecionar pasta para Sequência PNG');
  if (pick.canceled || !pick.dirPath) return { canceled: true };

  onProgress?.('Preparando imagens...');

  const safeName = sanitizeExportName(projectName);
  const offscreen = document.createElement('canvas');
  let count = 0;

  const images=exportImages();
  try {
    await images.preload(layers,sFrame,eFrame);
    for (let f = sFrame; f <= eFrame; f++) {
      onProgress?.(`Exportando PNG ${f}/${eFrame}...`);
      renderFrameToCanvas(offscreen, layers, f, width, height, typeof transparentBg==='function' ? transparentBg(f) : transparentBg ? null : '#ffffff', true, postProcess);
      const dataUrl = withPngDensity(offscreen.toDataURL('image/png'), dpi);
      const pad = String(f).padStart(4, '0');
      const writeRes = await window.harmonyAPI.writeFrameToDir(pick.dirPath, `${safeName}_${pad}.png`, dataUrl);
      if (!writeRes?.ok) {
        return { canceled: false, error: writeRes?.error || 'Falha ao gravar PNG' };
      }
      count++;
      await new Promise((r) => setTimeout(r, 0));
    }

    await window.harmonyAPI.openPath(pick.dirPath);
    return { canceled: false, dirPath: pick.dirPath, count };
  } finally {
    images.release();
    onProgress?.('');
  }
}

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

function mapFrameToPalette(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  palette: number[][],
  ditherStrength: number,
  transparentIndex: number,
  unchangedMask: Uint8Array | null,
  renderedOut: Uint8ClampedArray
): Uint8Array {
  const totalPixels = w * h;
  const out = new Uint8Array(totalPixels);
  const lut = new Int16Array(65536);
  lut.fill(-1);
  const palLen = palette.length;

  const findNearest = (r: number, g: number, b: number): number => {
    const key = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
    const cached = lut[key];
    if (cached !== -1) return cached;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < palLen; i++) {
      if (i === transparentIndex) continue;
      const c = palette[i];
      const dr = r - c[0];
      const dg = g - c[1];
      const db = b - c[2];
      // Perceptual weighted RGB distance keeps skin tones, warm highlights & soft shading far cleaner!
      const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
        if (dist === 0) break;
      }
    }
    lut[key] = bestIdx;
    return bestIdx;
  };

  if (ditherStrength <= 0) {
    for (let i = 0; i < totalPixels; i++) {
      if (unchangedMask && unchangedMask[i]) {
        out[i] = transparentIndex;
        continue;
      }
      const p = i * 4;
      const idx = findNearest(rgba[p], rgba[p + 1], rgba[p + 2]);
      out[i] = idx;
      const c = palette[idx];
      renderedOut[p] = c[0];
      renderedOut[p + 1] = c[1];
      renderedOut[p + 2] = c[2];
      renderedOut[p + 3] = 255;
    }
    return out;
  }

  // Serpentine Floyd-Steinberg error diffusion with flat-color exact-match guard (zero speckles on white/flat fills!)
  let errCurr = new Float32Array((w + 2) * 3);
  let errNext = new Float32Array((w + 2) * 3);
  const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
  const clampErr = (v: number) => (v < -48 ? -48 : v > 48 ? 48 : v);

  for (let y = 0; y < h; y++) {
    const leftToRight = (y & 1) === 0;
    const xStart = leftToRight ? 0 : w - 1;
    const xEnd = leftToRight ? w : -1;
    const xStep = leftToRight ? 1 : -1;
    const rowOff = y * w;

    for (let x = xStart; x !== xEnd; x += xStep) {
      const i = rowOff + x;
      if (unchangedMask && unchangedMask[i]) {
        out[i] = transparentIndex;
        continue;
      }
      const p = i * 4;
      const eOff = (x + 1) * 3;
      const origR = rgba[p];
      const origG = rgba[p + 1];
      const origB = rgba[p + 2];

      const r = clampByte(origR + errCurr[eOff]);
      const g = clampByte(origG + errCurr[eOff + 1]);
      const b = clampByte(origB + errCurr[eOff + 2]);

      const idx = findNearest(r, g, b);
      out[i] = idx;
      const c = palette[idx];
      renderedOut[p] = c[0];
      renderedOut[p + 1] = c[1];
      renderedOut[p + 2] = c[2];
      renderedOut[p + 3] = 255;

      // Skip error diffusion if original pixel already matches a palette color tightly (keeps flat cel colors 100% clean)
      const oDr = origR - c[0];
      const oDg = origG - c[1];
      const oDb = origB - c[2];
      if (oDr * oDr + oDg * oDg + oDb * oDb <= 6) continue;

      const dr = clampErr((r - c[0]) * ditherStrength);
      const dg = clampErr((g - c[1]) * ditherStrength);
      const db = clampErr((b - c[2]) * ditherStrength);

      const aheadOff = (x + 1 + xStep) * 3;
      const backOff = (x + 1 - xStep) * 3;

      // 7/16 ahead on current row
      errCurr[aheadOff] += dr * 0.4375;
      errCurr[aheadOff + 1] += dg * 0.4375;
      errCurr[aheadOff + 2] += db * 0.4375;

      // 3/16 down-back, 5/16 down, 1/16 down-ahead on next row
      errNext[backOff] += dr * 0.1875;
      errNext[backOff + 1] += dg * 0.1875;
      errNext[backOff + 2] += db * 0.1875;

      errNext[eOff] += dr * 0.3125;
      errNext[eOff + 1] += dg * 0.3125;
      errNext[eOff + 2] += db * 0.3125;

      errNext[aheadOff] += dr * 0.0625;
      errNext[aheadOff + 1] += dg * 0.0625;
      errNext[aheadOff + 2] += db * 0.0625;
    }

    const tmp = errCurr;
    errCurr = errNext;
    errNext = tmp;
    errNext.fill(0);
  }

  return out;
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
  try {
    await images.preload(layers,sFrame,eFrame);
    for (let f = sFrame; f <= eFrame; f += frameStep) {
      onProgress?.(`Codificando GIF frame ${f}/${eFrame} (${profile.gifW}×${profile.gifH})...`);
      renderFrameToCanvas(srcCanvas, layers, f, width, height, '#ffffff', true, postProcess);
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
        const mask = useDeltaTransparency ? new Uint8Array(totalPixels) : null;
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

      const renderedOut: Uint8ClampedArray = prevRendered
        ? new Uint8ClampedArray(prevRendered)
        : new Uint8ClampedArray(totalPixels * 4);
      const index = mapFrameToPalette(
        data,
        gifW,
        gifH,
        palette,
        ditherStrength,
        transparentIndex,
        unchangedMask,
        renderedOut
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
    images.release();
    onProgress?.('');
    srcCanvas.width = 0;
    srcCanvas.height = 0;
    gifCanvas.width = 0;
    gifCanvas.height = 0;
  }
}

export async function exportVideoAnimation(
  layers: DrawingLayer[],
  startFrame: number,
  endFrame: number,
  fps: number,
  width: number,
  height: number,
  projectName: string,
  onProgress?: (msg: string) => void,
  postProcess?: PostProcessSettings | null,
  webmOnly=false
): Promise<{ canceled?: boolean; filePath?: string; error?: string }> {
  if (!window.harmonyAPI) return { canceled: true };
  const sFrame = Math.min(startFrame, endFrame);
  const eFrame = Math.max(startFrame, endFrame);

  // Enforce even dimensions so H.264/MP4 never fails on odd-sized cropped canvases
  const videoW = Math.max(2, width % 2 === 0 ? width : width + 1);
  const videoH = Math.max(2, height % 2 === 0 ? height : height + 1);
  const canvas = document.createElement('canvas');
  const srcCanvas = videoW !== width || videoH !== height ? document.createElement('canvas') : null;
  const images=exportImages();

  try {
    onProgress?.('Preparando imagens...');
    await images.preload(layers, sFrame, eFrame);

    canvas.width = videoW;
    canvas.height = videoH;
    const outCtx = srcCanvas ? canvas.getContext('2d') : null;

    const drawVideoFrame = (f: number) => {
      if (srcCanvas && outCtx) {
        renderFrameToCanvas(srcCanvas, layers, f, width, height, '#ffffff', true, postProcess);
        outCtx.fillStyle = '#ffffff';
        outCtx.fillRect(0, 0, videoW, videoH);
        outCtx.drawImage(srcCanvas, 0, 0);
      } else {
        renderFrameToCanvas(canvas, layers, f, width, height, '#ffffff', true, postProcess);
      }
    };

    const safeFps = Math.max(1, fps);
    const record = async (mimeType: string) => {
      let stream = canvas.captureStream(0);
      try {
        let videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
        if (!videoTrack || typeof videoTrack.requestFrame !== 'function') {
          stream.getTracks().forEach((t) => t.stop());
          stream = canvas.captureStream(safeFps);
          videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
        }
        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
        } catch (error) {
          if (mimeType.startsWith('video/mp4')) return null;
          throw error;
        }

        const chunks: Blob[] = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };

        let failed = false;
        const donePromise = new Promise<Blob | null>((resolve) => {
          recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
          recorder.onerror = () => { failed = true; resolve(null); };
        });

        drawVideoFrame(sFrame);
        try {
          recorder.start(250);
        } catch (error) {
          if (mimeType.startsWith('video/mp4')) return null;
          throw error;
        }
        const frameDuration = 1000 / safeFps;
        let nextTick = performance.now();

        for (let f = sFrame; f <= eFrame && !failed; f++) {
          onProgress?.(`Renderizando Vídeo frame ${f}/${eFrame}...`);
          if (f > sFrame) drawVideoFrame(f);
          videoTrack?.requestFrame?.();
          // Clamp pacing so slow frames never cause subsequent fast frames to burst at 0ms
          const now = performance.now();
          nextTick = Math.max(nextTick + frameDuration, now + frameDuration * 0.65);
          const waitMs = Math.max(1, nextTick - now);
          await new Promise((r) => setTimeout(r, waitMs));
        }

        // Hold final frame for one full frame duration before stopping so it isn't truncated
        await new Promise((r) => setTimeout(r, Math.max(16, Math.round(frameDuration))));

        if (recorder.state !== 'inactive') recorder.stop();
        return await donePromise;
      } finally {
        stream.getTracks().forEach(t => t.stop());
      }
    };

    // Electron can advertise AVC yet emit no data. Retry MP4 with VP9 before WebM.
    let codec = pickSupportedVideoCodec(webmOnly);
    const attempts = [codec];
    if (codec.ext === 'mp4') {
      const vp9 = 'video/mp4;codecs=vp9';
      if (MediaRecorder.isTypeSupported(vp9)) attempts.push({ ...codec, mimeType: vp9 });
      attempts.push(pickSupportedVideoCodec(true));
    }
    let blob: Blob | null = null;
    for (const candidate of attempts) {
      if (candidate !== codec) onProgress?.('Tentando ' + candidate.mimeType + '...');
      codec = candidate;
      blob = await record(codec.mimeType);
      if (blob?.size) break;
    }
    if (!blob?.size) throw new Error('O gravador não produziu vídeo. Nenhum arquivo foi salvo.');
    const buffer = await blob.arrayBuffer();

    const safeName = sanitizeExportName(projectName);
    const res = await window.harmonyAPI.saveBinaryFile(
      `${safeName}.${codec.ext}`,
      codec.label,
      [codec.ext],
      new Uint8Array(buffer)
    );
    return res;
  } finally {
    images.release();
    onProgress?.('');
    canvas.width = 0;
    canvas.height = 0;
    if (srcCanvas) {
      srcCanvas.width = 0;
      srcCanvas.height = 0;
    }
  }
}
