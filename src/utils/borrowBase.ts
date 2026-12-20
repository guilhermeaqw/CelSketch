import type { LayerBitmapCache } from './layerHistoryCache.ts';
import { pixelGroup } from './celIdentity.ts';

// Hints never retain a canvas or stroke list. Every hit checks the current
// owner because the governor can recycle a surface without consulting us.
const hints = new WeakMap<LayerBitmapCache, Map<number,string>>();
type Entry = LayerBitmapCache extends Map<string,infer T> ? T : never;

export function borrowBase(cache:LayerBitmapCache, group:number, suffix:string,
  valid:(entry:Entry)=>boolean, tick:number) {
  let index=hints.get(cache);
  if(!index) hints.set(cache,index=new Map());
  const match=(id:string,entry:Entry)=>{
    if(entry.checkpoint || !id.endsWith(suffix) || !valid(entry) ||
       pixelGroup(entry.strokesRef)!==group ||
       entry.canvas.getContext('2d')?.isContextLost?.())return;
    entry.lastUse=tick;
    return entry.canvas;
  };
  const key=index.get(group);
  if(key!==undefined){
    const current=cache.get(key);
    const hit=current && match(key,current);
    if(hit)return hit;
    index.delete(group);
  }
  for(const [id,entry] of cache){
    const hit=match(id,entry);
    if(!hit)continue;
    if(index.size>=Math.max(1,cache.size))index.clear();
    index.set(group,id);
    return hit;
  }
}
