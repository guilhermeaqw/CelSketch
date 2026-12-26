import { exportImages } from './layerResolver';
import { type DrawingLayer, type PostProcessSettings } from '../types/harmony';
import { claimExportFrame } from './frameGlitch.ts';
import { createExportFrameCache, renderFrameToCanvas } from './canvasRenderer';
import { sanitizeExportName } from './exportName';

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
  const cache = createExportFrameCache();

  try {
    onProgress?.('Preparando imagens...');
    await images.preload(layers, sFrame, eFrame, false, true);

    canvas.width = videoW;
    canvas.height = videoH;
    const outCtx = srcCanvas ? canvas.getContext('2d') : null;

    // Holds skip rendering entirely; the recorder still gets its frame via
    // requestFrame at the same pacing, so duration/timing are unchanged.
    const drawVideoFrame = (f: number) => {
      if (claimExportFrame(cache, canvas, layers, f, width, height, '#ffffff', true, postProcess)) return;
      if (srcCanvas && outCtx) {
        renderFrameToCanvas(srcCanvas, layers, f, width, height, '#ffffff', true, postProcess, undefined, undefined, false, cache);
        outCtx.fillStyle = '#ffffff';
        outCtx.fillRect(0, 0, videoW, videoH);
        outCtx.drawImage(srcCanvas, 0, 0);
      } else {
        renderFrameToCanvas(canvas, layers, f, width, height, '#ffffff', true, postProcess, undefined, undefined, false, cache);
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
    cache.release();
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
