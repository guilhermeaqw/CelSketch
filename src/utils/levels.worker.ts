import { mapLevels } from './levelsPixels';
import { traceSelectionPath } from './selectionUtils';
import type { FilterCut } from './filterAsync';

declare const FileReaderSync: new () => { readAsDataURL(blob: Blob): string };

type Job = { bitmap: ImageBitmap; lut: Uint8Array; cut: FilterCut };

self.onmessage = async ({ data: { bitmap, lut, cut } }: MessageEvent<Job>) => {
  const { width, height } = bitmap;
  const { x, y, w, h, polys, inverted } = cut;
  try {
    // Pointwise LUTs need no pixels outside the padded selection bounds.
    const source = new OffscreenCanvas(w, h);
    const ctx = source.getContext('2d', { willReadFrequently: true });
    const output = new OffscreenCanvas(w, h);
    const target = output.getContext('2d', { willReadFrequently: true });
    if (!ctx || !target) throw Error('Canvas unavailable');
    ctx.drawImage(bitmap, -x, -y);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, w, h);
    mapLevels(pixels.data, lut);
    ctx.putImageData(pixels, 0, 0);
    const path = new Path2D();
    traceSelectionPath(path, polys, inverted, width, height, x, y);
    target.clip(path, 'evenodd');
    target.drawImage(source, 0, 0);
    const blob = await output.convertToBlob({ type: 'image/png' });
    if (!blob.size || ctx.isContextLost() || target.isContextLost()) throw Error('Lost canvas');
    self.postMessage({ url: new FileReaderSync().readAsDataURL(blob) });
  } catch {
    self.postMessage({ failed: true });
  } finally {
    bitmap.close();
  }
};
