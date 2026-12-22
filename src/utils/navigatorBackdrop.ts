import type { DrawingLayer } from '../types/harmony';
import { getEffectiveFrameStrokes } from './frameIndex.ts';
import { independentOfImages } from './strokeAssets.ts';

type Context = CanvasRenderingContext2D;
type Backdrop = { buffer:Context; key:string; order:WeakMap<DrawingLayer,number> };
// One reduced image per live Navigator. Never pin an old document in memory.
const previews = new WeakMap<Context,Backdrop>();

export function navigatorBackdrop(output:Context, stack:DrawingLayer[], index:number, frame:number,
  scale:number, paper:string|null, active:string) {
  // Called at every group boundary. Only scan the stack at the start or
  // immediately before painting the active base, never inside a clip group.
  if (stack.length < 4 || scale >= 1 || (index !== 0 && stack[index]?.id !== active)) return 0;
  const end = index || stack.findIndex(layer => layer.id === active);
  if (end < 3 || output.isContextLost?.()) return 0;
  const base = stack[end];
  if (base.type !== 'drawing' || base.clippingMask) return 0;
  // These flags above the prefix can change visibility, paper or output isolation.
  for (let i = end; i < stack.length; i++) {
    const layer = stack[i];
    if (layer.background || layer.solo || layer.adjustment) return 0;
  }
  const {width,height}=output.canvas;
  if (width*height>1024*768) return 0;
  const key = JSON.stringify([frame,width,height,scale,paper,active,end]);
  const cached=previews.get(output);
  let matches = cached && cached.key === key && !cached.buffer.isContextLost?.();
  if (matches && cached) {
    for (let i = 0; i < end; i++) {
      if (cached.order.get(stack[i]) !== i) { matches = false; break; }
    }
  }
  if (index === 0) {
    if (!matches || !cached) return 0;
    output.save();
    try {
      output.globalCompositeOperation='copy';
      output.drawImage(cached.buffer.canvas,0,0);
    } finally { output.restore(); }
    return end;
  }
  if (matches) return 0;
  // A mask or ancestor outside the prefix can change independently. Check
  // every link, including folder parents, before publishing the snapshot.
  const ids = new Set<string>();
  const order = new WeakMap<DrawingLayer,number>();
  for (let i = 0; i < end; i++) ids.add(stack[i].id);
  for (let i = 0; i < end; i++) {
    const layer = stack[i];
    if ((layer.maskLayerId && !ids.has(layer.maskLayerId)) ||
        (layer.parentId && !ids.has(layer.parentId)) || layer.adjustment ||
        (layer.type === 'drawing' && !independentOfImages(getEffectiveFrameStrokes(layer,frame)))) return 0;
    order.set(layer,i);
  }
  const canvas=cached?.buffer.canvas ?? document.createElement('canvas');
  if(!cached) canvas.addEventListener('contextlost',()=>previews.delete(output),{once:true});
  previews.delete(output);
  if(canvas.width!==width)canvas.width=width;
  if(canvas.height!==height)canvas.height=height;
  const buffer=canvas.getContext('2d');
  if(!buffer || buffer.isContextLost?.())return 0;
  buffer.globalCompositeOperation='copy';
  buffer.drawImage(output.canvas,0,0);
  if (buffer.isContextLost?.()) return 0;
  previews.set(output,{buffer,key,order});
  return 0;
}
