import type { Stroke } from '../types/harmony';

export const blockSize=32;
export type Block={x:number;y:number;rx:number;ry:number;margin:number};
const spatialBlocks=new WeakMap<Stroke[],(Block|null)[]>();

export function strokeBlocks(strokes:Stroke[]) {
  let index=spatialBlocks.get(strokes);
  if(!index) {
    index=[];
    spatialBlocks.set(strokes,index);
  }
  return index;
}

// Only appendCel guarantees an identical prefix. Transfer ownership rather
// than retaining a second copy for each undo snapshot. Never index tails.
export function transferStrokeBlocks(base:Stroke[],next:Stroke[]) {
  if(base.length<128 || next.length<=base.length) return;
  const index=spatialBlocks.get(base);
  if(!index) return;
  spatialBlocks.delete(base);
  spatialBlocks.set(next,index);
}
