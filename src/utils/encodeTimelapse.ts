import { BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';

type Capture = File | string;
const FPS = 15;

async function decode(frame: Capture, index: number) {
  const image = new Image();
  const url = typeof frame === 'string' ? frame : URL.createObjectURL(frame);
  try {
    image.src = url;
    await image.decode();
    return image;
  } catch {
    const name = typeof frame === 'string' ? 'quadro ' + (index + 1) : frame.name;
    throw new Error('Não foi possível ler ' + name + '. Confira a sequência de imagens.');
  } finally {
    if (typeof frame !== 'string') URL.revokeObjectURL(url);
  }
}

// Use a media clock, independent of repaint rate, window focus and decoding time.
export async function encodeTimelapse(frames: readonly Capture[], progress: (percent: number) => void) {
  if (!frames.length) throw new Error('Nenhum quadro disponível.');
  const first = await decode(frames[0], 0);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1920 / Math.max(first.naturalWidth, first.naturalHeight));
  const even = (n: number) => Math.max(2, Math.ceil(n * scale / 2) * 2);
  canvas.width = even(first.naturalWidth);
  canvas.height = even(first.naturalHeight);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Não foi possível preparar o vídeo.');

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  let encoded = 0;
  const video = new CanvasSource(canvas, {
    codec: 'avc', bitrate: 6_000_000, latencyMode: 'quality',
    onEncodedPacket: () => { encoded++; }
  });
  output.addVideoTrack(video, { frameRate: FPS });
  try {
    await output.start();
    let last = -1;
    for (let i = 0; i < frames.length; i++) {
      const img = i === 0 ? first : await decode(frames[i], i);
      const fit = Math.min(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
      const w = Math.round(img.naturalWidth * fit), h = Math.round(img.naturalHeight * fit);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, Math.floor((canvas.width - w) / 2), Math.floor((canvas.height - h) / 2), w, h);
      await video.add(i / FPS, 1 / FPS);
      const pct = Math.floor((i + 1) * 99 / frames.length);
      if (pct !== last) progress(last = pct);
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  }
  if (!target.buffer?.byteLength || encoded !== frames.length) {
    throw new Error('O vídeo ficou incompleto. Nenhum arquivo foi salvo.');
  }
  progress(100);
  return new Uint8Array(target.buffer);
}
