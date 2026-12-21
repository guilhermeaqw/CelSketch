import type { DrawingLayer } from '../types/harmony';
import { getEffectiveFrameStrokes } from './frameIndex.ts';
import { independentOfImages } from './strokeAssets.ts';

type Context = CanvasRenderingContext2D;
type Backdrop = { buffer:Context; key:string; order:WeakMap<DrawingLayer,number> };
// One reduced image per live Navigator. Never pin an old document in memory.
const previews = new WeakMap<Context,Backdrop>();

export function navigatorBackdrop(output:Context, stack:DrawingLayer[], index:number, frame:number,
  scale:number, paper:string|null, active:string) {
  const last = stack.length-1;
  const top = stack[last];
  if (last<3 || (index!==0 && index!==last) || top.id!==active || top.type!=='drawing' ||
      top.clippingMask || top.background || top.solo || top.adjustment || scale>=1) return 0;
  const {width,height}=output.canvas;
  if (width*height>1024*768) return 0;
  const key = JSON.stringify([frame,width,height,scale,paper,active,last]);
  const cached=previews.get(output);
  if(index===0){
    if(!cached || cached.key!==key || cached.buffer.isContextLost?.()) return 0;
    for(let i=0;i<last;i++) if(cached.order.get(stack[i])!==i) return 0;
    output.save();
    try {
      output.globalCompositeOperation='copy';
      output.drawImage(cached.buffer.canvas,0,0);
    } finally { output.restore(); }
    return last;
  }
  // At the top of a clipping group the output already includes the masks.
  // Changing the active drawing must never change the underlying projection.
  if(output.isContextLost?.())return 0;
  const order=new WeakMap<DrawingLayer,number>();
  for(let i=0;i<last;i++){
    const layer=stack[i];
    if(layer.maskLayerId===active || layer.parentId===active || layer.adjustment ||
       (layer.type==='drawing' && !independentOfImages(getEffectiveFrameStrokes(layer,frame)))) return 0;
    order.set(layer,i);
  }
  if(cached && cached.key===key && !cached.buffer.isContextLost?.() &&
     stack.every((layer,i)=>i===last || cached.order.get(layer)===i)) return 0;
  const canvas=cached?.buffer.canvas ?? document.createElement('canvas');
  if(!cached) canvas.addEventListener('contextlost',()=>previews.delete(output),{once:true});
  previews.delete(output);
  if(canvas.width!==width)canvas.width=width;
  if(canvas.height!==height)canvas.height=height;
  const buffer=canvas.getContext('2d');
  if(!buffer || buffer.isContextLost?.())return 0;
  buffer.globalCompositeOperation='copy';
  buffer.drawImage(output.canvas,0,0);
  previews.set(output,{buffer,key,order});
  return 0;
}
