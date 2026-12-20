import { attentionPixels } from './visualAttention';

declare const FileReaderSync: new () => { readAsDataURL(blob: Blob): string };

self.onmessage = async ({ data }: MessageEvent<ImageData>) => {
  try {
    const { width, height } = data;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Canvas indisponível');
    data.data.set(attentionPixels(data.data, width, height));
    ctx.putImageData(data, 0, 0);
    self.postMessage(new FileReaderSync().readAsDataURL(await canvas.convertToBlob()));
  } catch {
    self.postMessage(null);
  }
};
