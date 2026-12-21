import type { Stroke } from '../../types/harmony';
import { resizeOffset } from '../../store/expandCanvas';
import { createBitmapCanvas, type LayerBitmapCache } from '../../utils/layerHistoryCache';

// Reuse only unfiltered native ink. On expansion a previously clipped stroke
// may become visible, so keep the replay path when its bounds touch that edge.
export function reusableInk(before: Stroke[], after: Stroke[], oldW: number, oldH: number,
  width: number, height: number) {
  const offset = resizeOffset(before,after);
  if (!offset || !Number.isInteger(offset.x) || !Number.isInteger(offset.y)) return;
  const {x,y} = offset;
  for (const stroke of before) {
    if (!['brush','eraser','pencil'].includes(stroke.tool) || stroke.dabErase ||
        ![undefined,'sai_pen','sai_inkpen','fio_ink','node_kuro','node_sumi'].includes(stroke.preset) ||
        stroke.clipPolys?.length || stroke.clipInverted || stroke.pressureMapping?.stamp ||
        stroke.pressureMapping?.sizeCode || stroke.pressureMapping?.inkCode ||
        stroke.pressureMapping?.shapeCode || !(stroke.size>0)) return;
    const pad = 2 * stroke.size + 8;
    if ((x>0 || y>0 || width>oldW+x || height>oldH+y) && stroke.points.some(p =>
      (x>0 && p.x<=pad) || (y>0 && p.y<=pad) ||
      (width>oldW+x && p.x>=oldW-pad) || (height>oldH+y && p.y>=oldH-pad))) return;
  }
  return offset;
}

export function seedResizedInk(cache:LayerBitmapCache, key:string, strokes:Stroke[],
  width:number,height:number,tick:number) {
  const old = cache.get(key);
  if (!old || !strokes.length || (old.width===width && old.height===height) ||
      old.canvas.width!==old.width || old.canvas.height!==old.height ||
      old.imgTick!==tick || width*height>8_000_000 || old.width*old.height>8_000_000 ||
      old.canvas.getContext('2d')?.isContextLost?.()) return;
  const offset = reusableInk(old.strokesRef,strokes,old.width,old.height,width,height);
  if (!offset) return;
  const canvas = createBitmapCanvas(cache);
  canvas.width=width;
  canvas.height=height;
  const ctx = canvas.getContext('2d');
  if (!ctx || ctx.isContextLost?.()) return;
  ctx.drawImage(old.canvas,offset.x,offset.y);
  old.canvas.width=old.canvas.height=0;
  cache.set(key,{...old,canvas,width,height,strokesRef:strokes});
  const checkpoint = cache.get(key+':history');
  if (checkpoint) {
    checkpoint.canvas.width=checkpoint.canvas.height=0;
    cache.delete(key+':history');
  }
}
