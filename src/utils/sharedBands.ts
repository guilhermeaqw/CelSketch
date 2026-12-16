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
  layers:DrawingLayer[], frame:number, width:number, height:number, scale:number) {
  const qa = window as Window & {__disableSharedProjection?:boolean; __sharedHits?:number};
  if (qa.__disableSharedProjection || stack[start].clippingMask) return 0;
  for (const source of sources) {
    const band = source.borrow(layers,frame,stack[start]);
    if (!band || band.canvas.width !== width || band.canvas.height !== height) continue;
    let next = start;
    for (let i=band.from;i<band.end;i++) {
      const item = band.ordered[i];
      if (item.type === 'folder') continue;
      if (item !== stack[next++]) return 0;
    }
    if (stack[next]?.clippingMask || next === start) return 0;
    ctx.save();
    try {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(band.canvas,0,0,width*scale,height*scale);
    } finally {
      ctx.restore();
    }
    if (typeof qa.__sharedHits === 'number') qa.__sharedHits++;
    return next-start;
  }
  return 0;
}
