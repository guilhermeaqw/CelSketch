import { navigatorBackdrop } from './navigatorBackdrop.ts';
import type { DrawingLayer } from '../types/harmony';
import type { LiveComposition } from '../components/canvas/liveComposition';

const sources = new Set<Pick<LiveComposition,'borrow'>>();
export function exposeComposition(source: Pick<LiveComposition,'borrow'>) {
  sources.add(source);
  return () => { sources.delete(source); };
}

// Match the complete range before touching the destination. The preview may
// have yielded since the previous call, so never retain canvases across calls.
export function drawSharedBand(ctx:CanvasRenderingContext2D, stack:DrawingLayer[], start:number,
  layers:DrawingLayer[], frame:number, width:number, height:number, scale:number, paper?:string|null, active?:string) {
  const qa = window as Window & {__disableSharedProjection?:boolean; __sharedHits?:number};
  if (qa.__disableSharedProjection || stack[start].clippingMask) return 0;
  if(active && paper!==undefined) {
    const reused=navigatorBackdrop(ctx,stack,start,frame,scale,paper,active);
    if(reused){
      if(typeof qa.__sharedHits==='number') qa.__sharedHits++;
      return reused;
    }
  }
  for (const source of sources) {
    const band = source.borrow(layers,frame,stack[start]);
    if (!band || band.canvas.width !== width || band.canvas.height !== height) continue;
    let next = start;
    for (let i=band.from;i<band.end;i++) {
      const item = band.ordered[i];
      if (item.type === 'folder' && item !== stack[next]) continue;
      if (item !== stack[next++]) return 0;
    }
    if (stack[next]?.clippingMask || next === start) return 0;
    ctx.save();
    try {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const w = width*scale, h = height*scale;
      const preview = start === 0 && paper !== undefined && band.revision && scale < 1 && ctx.getTransform().isIdentity
        ? reducedBand(band.canvas,band.revision,w,h,paper,ctx.canvas) : undefined;
      if (preview) {
        // The lower projection already contains the paper. Copy exactly once
        // to avoid rounding semi-transparent pixels against it twice.
        ctx.globalCompositeOperation='copy';
        ctx.drawImage(preview,0,0);
      }
      else ctx.drawImage(band.canvas,0,0,w,h);
    } finally {
      ctx.restore();
    }
    if (typeof qa.__sharedHits === 'number') qa.__sharedHits++;
    return next-start;
  }
  return 0;
}

// One disposable preview per live source. Never hold a document or source alive.
type Preview = {
  paper: string|null
  revision: object
  width: number
  height: number
  ctx: CanvasRenderingContext2D
};
const previews = new WeakMap<HTMLCanvasElement,Preview>();

function reducedBand(source:HTMLCanvasElement,revision:object,width:number,height:number,paper:string|null,target:HTMLCanvasElement) {
  const {width:w,height:h}=target;
  if (w < 1 || h < 1 || w*h > 256*1024) return;
  const prior = previews.get(source);
  if (prior?.ctx.isContextLost?.()) return;
  if (prior && prior.paper === paper && prior.revision === revision && prior.ctx.canvas.width === w && prior.ctx.canvas.height === h &&
      prior.width === width && prior.height === height)
    return prior.ctx.canvas;

  const canvas = prior?.ctx.canvas ?? document.createElement('canvas');
  // Resize without allocating a landscape-by-portrait intermediate.
  if (canvas.width > w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  if (canvas.width !== w) canvas.width = w;
  const ctx = prior?.ctx ?? canvas.getContext('2d',{willReadFrequently:false});
  if (!ctx) return;
  if (!prior) canvas.addEventListener('contextrestored', () => previews.delete(source));
  ctx.clearRect(0,0,w,h);
  if (paper) { ctx.fillStyle=paper; ctx.fillRect(0,0,w,h); }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source,0,0,width,height);
  if (ctx.isContextLost?.()) return;
  previews.set(source,{paper,revision,width,height,ctx});
  return canvas;
}
