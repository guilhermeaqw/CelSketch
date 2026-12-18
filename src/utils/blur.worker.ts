import { traceSelectionPath } from './selectionUtils';
declare const FileReaderSync: new () => { readAsDataURL(blob:Blob):string };
import { blurPixels } from './blurPixels';
import type { BlurSettings } from './blurUtils';

self.onmessage = async ({data}: MessageEvent<{bitmap: ImageBitmap; cfg: BlurSettings; encode: boolean; cut?:import('./filterAsync').FilterCut}>) => {
  const { bitmap, cfg, encode } = data;
  const {width:w, height:h} = bitmap;
  const canvas = new OffscreenCanvas(w,h);
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  try {
    if (!ctx) throw Error('Canvas unavailable');
    if (cfg.mode === 'gaussian') {
      ctx.filter = 'blur(' + Math.min(80,Math.max(encode ? 0.5 : 0.1,cfg.radius)).toFixed(1) + 'px)';
      ctx.drawImage(bitmap,0,0);
      ctx.filter = 'none';
      bitmap.close();
    } else {
      const src = new OffscreenCanvas(w,h);
      const input = src.getContext('2d',{willReadFrequently:true});
      if (!input) throw Error('Source unavailable');
      input.drawImage(bitmap,0,0);
      bitmap.close();
      blurPixels(input,ctx,w,h,cfg);
      if (input.isContextLost()) throw Error('Lost source');
      src.width = 0;
    }
    if (ctx.isContextLost()) throw Error('Lost filter');
    if (encode) {
      let output = canvas;
      if (data.cut) {
        const cut = data.cut;
        output = new OffscreenCanvas(cut.w,cut.h);
        const target = output.getContext('2d',{willReadFrequently:true});
        if (!target) throw Error('Selection unavailable');
        const path = new Path2D();
        traceSelectionPath(path,cut.polys,cut.inverted,w,h,cut.x,cut.y);
        target.clip(path,'evenodd');
        target.drawImage(canvas,-cut.x,-cut.y);
        if (target.isContextLost()) throw Error('Selection lost');
      }
      const blob = await output.convertToBlob({type:'image/png'});
      if (!blob.size || ctx.isContextLost()) throw Error('PNG failed');
      self.postMessage({url:new FileReaderSync().readAsDataURL(blob)});
    } else {
      const result = canvas.transferToImageBitmap();
      self.postMessage({result},{transfer:[result]});
    }
  } catch {
    self.postMessage({failed:true});
  } finally {
    bitmap.close();
    canvas.width = 0;
  }
};
