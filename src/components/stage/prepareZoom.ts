import type { useStageNavigation } from './useStageNavigation';
import { useHarmonyStore as store } from '../../store/useHarmonyStore';
import { pageProjection } from './pageProjection';
import { viewportLayer } from '../canvas/infiniteView';
import { isLayerEffectivelyVisible, getEffectiveCelSourceFrame, getInterpolatedLayerTransform } from '../../utils/layerResolver';
import { createBitmapCanvas } from '../../utils/layerHistoryCache';
import { layerCacheCapacity } from '../../utils/bitmapBudget';
import { independentOfImages } from '../../utils/strokeAssets';
import { deferredAirbrush } from '../../utils/softAirbrush';
import { noteCacheGrowth, nextBitmapAccessTick } from '../../utils/layerBitmapGovernor';
import { globalEcoMode } from '../../utils/renderQuality';

type Inputs = Parameters<typeof useStageNavigation>[0];
type View = {zoom:number;panX:number;panY:number};

// Stroke points are immutable after commit. Stop counting once the threshold
// is met, even for very long pen sessions.
const airbrushCost = new WeakMap<object,number>();
const dense = new WeakMap<object,boolean>();
function needsSlices(strokes:ReturnType<typeof store.getState>['layers'][number]['frames'][number]){
  const hit=dense.get(strokes);
  if(hit!==undefined)return hit;
  let cost=0;
  for(const st of strokes){
    if(st.preset!=='air_soft'||st.tool!=='brush'||st.clipPolys?.length||st.pressureMapping?.stamp)continue;
    const known=airbrushCost.get(st);
    if(known!==undefined){
      cost+=known;
      if(cost>12000){dense.set(strokes,true);return true}
      continue;
    }
    let subtotal=0;
    const step=Math.max(.65,st.size*.12);
    for(let j=1;j<st.points.length;j++){
      const a=st.points[j-1],b=st.points[j];
      subtotal+=Math.hypot(a.x-b.x,a.y-b.y)/step;
      if(cost+subtotal>12000){
        // Partial totals only prove density when this stroke alone crosses the threshold.
        if(subtotal>12000) airbrushCost.set(st,subtotal);
        dense.set(strokes,true);
        return true;
      }
    }
    airbrushCost.set(st,subtotal);
    cost+=subtotal;
  }
  dense.set(strokes,false);
  return false;
}

// Rebuild the first dense visible base in small slices while CSS holds
// the last complete frame. Never expose an intermediate bitmap.
export function prepareZoom(latest:{current:Inputs},canvas:HTMLCanvasElement,target:View,
  done:()=>void, current:()=>boolean) {
  const s=store.getState();
  const {scene,surfaces}=latest.current;
  const dpr=Math.min(scene.graphics.scale,window.devicePixelRatio||1);
  const rect=surfaces.containerRectRef.current ?? surfaces.containerRef.current?.getBoundingClientRect();
  if(!rect || target.zoom*dpr>=1 || !current() || s.cameraViewMode || s.infiniteCanvas ||
    s.layers.some(l=>l.adjustment || l.effects?.blur || l.effects?.dropShadow || l.effects?.glow || l.cameraEffects?.length)) return done();
  const cache=surfaces.layerBitmapCacheRef.current;
  const {width,height}=canvas;
  const cap=layerCacheCapacity(width,height,scene.isEcoMode);
  if(cap<2 || cache.size>cap) return done();
  const solo=s.layers.some(l=>l.solo && l.type!=='folder');
  let chosen: {layer:typeof s.layers[number];frame:number}|undefined;
  for(let i=s.layers.length-1;i>=0;i--){
    const layer=s.layers[i];
    if(layer.type!=='drawing'||!isLayerEffectivelyVisible(layer,s.layers,solo))continue;
    const frame=getEffectiveCelSourceFrame(layer,s.currentFrame);
    if(!frame)continue;
    if(needsSlices(layer.frames[frame])){chosen={layer,frame};break;}
  }
  if(!chosen)return done();
  const {layer,frame}=chosen;
  const strokes=layer.frames[frame];
  // Use Canvas2D's exact transform precision before choosing a surface.
  const display=canvas.getContext('2d');
  if(!display || display.isContextLost?.())return done();
  display.save();
  let matrix:DOMMatrix;
  try {
    display.setTransform(dpr,0,0,dpr,0,0);
    display.translate(rect.width/2+target.panX,rect.height/2+target.panY);
    display.rotate(s.rotation*Math.PI/180);
    display.scale(s.flipX?-target.zoom:target.zoom,target.zoom);
    display.translate(-s.canvasWidth/2,-s.canvasHeight/2);
    matrix=display.getTransform();
  } finally { display.restore(); }
  const page = pageProjection(matrix,width,height,s.canvasWidth,s.canvasHeight);
  const view=viewportLayer(page?.matrix ?? matrix,s.canvasWidth,s.canvasHeight,getInterpolatedLayerTransform(layer,s.currentFrame));
  const prefix=layer.id+':'+frame+':base';
  const key=prefix+view.key;
  const hit=cache.get(key);
  if(hit && hit.strokesRef===strokes && hit.width===width && hit.height===height &&
    hit.canvas.width===width && hit.canvas.height===height &&
    (hit.imgTick===surfaces.imageTick || independentOfImages(strokes)) &&
    !hit.canvas.getContext('2d')?.isContextLost?.()){
    // Match cachedLayer: unrelated image loads leave this completed base valid.
    if(hit.imgTick!==surfaces.imageTick)hit.imgTick=surfaces.imageTick;
    return done();
  }

  // Keep the previous viewport for an inverse gesture. Never increase the
  // surface budget, and don't overwrite the current frame if interrupted.
  const previous=Array.from(cache).filter(([id,e])=>id.startsWith(prefix+':') && !e.checkpoint);
  const spare=hit ? [key,hit] as const : previous.length>=2 || cache.size>=cap ? previous[0] : undefined;
  if(!spare && cache.size>=cap)return done();
  if(spare)cache.delete(spare[0]);
  const out=spare?.[1].canvas ?? createBitmapCanvas(cache);
  out.width=width;out.height=height;
  const ctx=out.getContext('2d');
  if(!ctx || ctx.isContextLost?.()){out.width=out.height=0;return done()}
  const skip=view.offscreenBlocks(strokes,width,height);
  const queue:Array<()=>boolean>=[];
  const eco=globalEcoMode;
  let index=0;
  const abandon=()=>{out.width=out.height=0;done()};
  function work():void{
    const now=store.getState();
    if(!current() || now.layers!==s.layers || now.currentFrame!==s.currentFrame || eco!==globalEcoMode ||
      surfaces.imageTick!==latest.current.surfaces.imageTick || cache.size>=cap || cache.has(key) ||
      ctx!.isContextLost?.())return abandon();
    const deadline=performance.now()+4;
    try{
      do{
        if(queue.length){
          if(queue[0]())queue.shift();
        }else if(index<strokes.length){
          const count=skip?.(index);
          if(count){index+=count;continue}
          const st=strokes[index++];
          if(st.tool==='brush' && st.preset==='air_soft' && !st.clipPolys?.length && !st.pressureMapping?.stamp)
            deferredAirbrush.set(ctx!,queue);
          try{view.paintCommitted(ctx!,st)}finally{deferredAirbrush.delete(ctx!)}
        }else{
          cache.set(key,{canvas:out,width,height,imgTick:surfaces.imageTick,strokesRef:strokes,
            lastUse:nextBitmapAccessTick(cache),costly:true});
          noteCacheGrowth(cache);
          requestAnimationFrame(done);
          return;
        }
      }while(performance.now()<deadline);
    }catch{return abandon()}
    // A continuous chain of high-priority scheduler.yield() calls can
    // starve animation frames. Yield to normal-priority tasks instead.
    const scheduler=(globalThis as {scheduler?:{postTask?:(fn:()=>void)=>Promise<void>}}).scheduler;
    if(scheduler?.postTask) void scheduler.postTask(work).catch(abandon);
    else requestAnimationFrame(work);
  }
  work();
}
