import { renderThermal } from './thermalView';
import { attentionField, attentionSize } from './visualAttention';


self.onmessage = async ({ data }: MessageEvent<ImageData>) => {
  try {
    const { width, height } = data;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Canvas indisponível');
    const size = attentionSize(width, height);
    const small = new OffscreenCanvas(size.width, size.height).getContext('2d');
    if (!small) throw Error('Canvas indisponível');
    ctx.putImageData(data, 0, 0);
    small.imageSmoothingQuality = 'high';
    small.drawImage(canvas, 0, 0, size.width, size.height);
    const source = small.getImageData(0, 0, size.width, size.height);
    const field = attentionField(source.data, size.width, size.height);
    renderThermal(data, field, size.width, size.height);
    ctx.putImageData(data, 0, 0);
    self.postMessage(await canvas.convertToBlob());
  } catch {
    self.postMessage(null);
  }
};
