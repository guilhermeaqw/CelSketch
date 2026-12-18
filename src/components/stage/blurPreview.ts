import type { Stroke } from '../../types/harmony';
import { applyBlurToCanvas, type BlurSettings } from '../../utils/blurUtils';
import { filterAsync } from '../../utils/filterAsync';

export class BlurPreview {
  private job?: AbortController;
  private key = '';
  private strokes?: Stroke[];
  private current?: HTMLCanvasElement;
  clear() {
    this.job?.abort();
    this.job = undefined;
    this.strokes = undefined;
    if (this.current) this.current.width = 0;
    this.current = undefined;
  }
  get(source:HTMLCanvasElement, strokes:Stroke[], key:string, cfg:BlurSettings, redraw:()=>void) {
    if (this.key === key && (this.strokes === strokes || (!strokes.length && !this.strokes?.length && this.job))) return this.current;
    if (this.strokes !== strokes) this.clear();
    this.job?.abort();
    const job = this.job = new AbortController();
    this.key = key;
    this.strokes = strokes;
    const scale = Math.min(1,1536/Math.max(source.width,source.height));
    const small = document.createElement('canvas');
    small.width = Math.max(1,Math.round(source.width*scale));
    small.height = Math.max(1,Math.round(source.height*scale));
    const ctx = small.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(source,0,0,small.width,small.height);
    const adjusted = {...cfg,radius:cfg.mode==='radial' ? cfg.radius : cfg.radius*scale};
    const publish = (bitmap?: ImageBitmap) => {
      if (job.signal.aborted) { bitmap?.close(); return; }
      const out = document.createElement('canvas');
      out.width = small.width;
      out.height = small.height;
      if (bitmap) {
        out.getContext('2d')?.drawImage(bitmap,0,0);
        bitmap.close();
      } else applyBlurToCanvas(small,out,adjusted);
      small.width = 0;
      if (this.current) this.current.width = 0;
      this.current = out;
      redraw();
    };
    void filterAsync(small,adjusted,false,job.signal).then(result => {
      if (typeof result !== 'string') publish(result);
    },()=>publish());
    return this.current;
  }
}
