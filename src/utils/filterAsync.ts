import type { BlurSettings } from './blurUtils';

export type FilterCut = {polys:import('../types/harmony').Point[][]; inverted:boolean; x:number; y:number; w:number; h:number};

export function filterAsync(source: HTMLCanvasElement, cfg: BlurSettings, encode: boolean, signal: AbortSignal, cut?:FilterCut) {
  return new Promise<ImageBitmap | string>((resolve,reject) => {
    if (signal.aborted) return reject(signal.reason);
    const worker = new Worker(new URL('./blur.worker.ts', import.meta.url), {type:'module'});
    const finish = (value?: ImageBitmap | string) => {
      signal.removeEventListener('abort',abort);
      worker.terminate();
      if (value) resolve(value);
      else reject(signal.reason ?? Error('Falha ao processar o desfoque.'));
    };
    const abort = () => finish();
    signal.addEventListener('abort',abort,{once:true});
    worker.onerror = worker.onmessageerror = abort;
    worker.onmessage = e => finish(encode ? e.data.url : e.data.result);
    createImageBitmap(source).then(bitmap => {
      if (signal.aborted) return bitmap.close();
      try { worker.postMessage({bitmap,cfg,encode,cut},[bitmap]); }
      catch { bitmap.close(); abort(); }
    },abort);
  });
}
