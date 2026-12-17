import { LiveComposition } from '../../src/components/canvas/liveComposition';
import { viewportLayer } from '../../src/components/canvas/infiniteView';
import { layerCacheCapacity } from '../../src/utils/bitmapBudget';
import { frameSlices } from '../../src/utils/frameRenderer';
import { cachedLayer, type LayerBitmapCache } from '../../src/utils/layerHistoryCache';
import { getInterpolatedLayerTransform } from '../../src/utils/layerResolver';
import { renderStroke } from '../../src/utils/strokePainter';
import type { DrawingLayer } from '../../src/types/harmony';

export function canvas(width:number,height:number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

export function reference(width:number,height:number) {
  const live = new LiveComposition();
  const cache: LayerBitmapCache = new Map();
  const ctx = canvas(width,height).getContext('2d')!;
  const capacity = layerCacheCapacity(width,height,false);
  return {
    update(layers:DrawingLayer[]) {
      const ordered = [...layers].reverse();
      ctx.clearRect(0,0,width,height);
      live.draw(ctx,ordered,layers[0].id,true,false,[1],(target,start,end)=>{
        target.save();
        for(let i=start;i<end;i++){
          const layer = ordered[i];
          if (!layer.visible) continue;
          const base = cachedLayer(cache,layer.id+':base',layer.frames[1],width,height,0,capacity,
            i===ordered.length-1,(c,s)=>renderStroke(c,s));
          target.globalAlpha = layer.opacity;
          target.drawImage(base,0,0);
        }
        target.restore();
      },false,{width,height});
      return ctx.canvas;
    },
    dispose(){
      live.clear();
      for(const item of cache.values()) item.canvas.width=0;
      cache.clear();
      ctx.canvas.width=0;
    }
  };
}

export function navigator(layers:DrawingLayer[], target:HTMLCanvasElement,width:number,height:number){
  const scale = target.width/width;
  const view = new DOMMatrix().scale(scale);
  const job = frameSlices(target,layers,1,target.width,target.height,null,false,undefined,undefined,
    {scale,painter:layer=>{
      const raster = viewportLayer(view,width,height,getInterpolatedLayerTransform(layer,1));
      return (ctx,stroke)=>raster.paintCommitted(ctx,stroke);
    }});
  for(const _ of job) { /* measure work without idle pauses */ }
}
