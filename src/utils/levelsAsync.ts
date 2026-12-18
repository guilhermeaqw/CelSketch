import type { FilterCut } from './filterAsync';

export async function levelsAsync(source: HTMLCanvasElement, lut: Uint8Array,
  signal: AbortSignal, cut: FilterCut): Promise<string> {
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(source);
  try {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./levels.worker.ts', import.meta.url), { type: 'module' });
    let fail: () => void;
    return await new Promise<string>((resolve, reject) => {
      fail = () => reject(signal.reason ?? Error('Levels failed'));
      signal.addEventListener('abort', fail, { once: true });
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => {
        if (typeof data?.url === 'string' && data.url.startsWith('data:image/png;base64,')) resolve(data.url);
        else fail();
      };
      worker.postMessage({ bitmap, lut, cut }, [bitmap]);
    }).finally(() => {
      signal.removeEventListener("abort", fail);
      worker.terminate();
    });
  } finally {
    bitmap.close();
  }
}
