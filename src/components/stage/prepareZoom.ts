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

import { canSlice, needsSlices } from './zoomDensity';

type Inputs = Parameters<typeof useStageNavigation>[0];
type View = {zoom:number;panX:number;panY:number};

export function prepareZoom(latest:{current:Inputs},canvas:HTMLCanvasElement,target:View,
  done:()=>void, current:()=>boolean) {
  const s=store.getState();
  const {scene,surfaces}=latest.current;
  const dpr=Math.min(scene.graphics.scale,window.devicePixelRatio||1);
  const rect=surfaces.containerRectRef.current ?? surfaces.containerRef.current?.getBoundingClientRect();
  if(!rect || target.zoom*dpr>=1 || !current() || s.cameraViewMode || s.infiniteCanvas ||
    s.layers.some(l=>l.adjustment || l.effects?.blur || l.effects?.dropShadow || l.effects?.outline?.enabled || l.effects?.glow || l.cameraEffects?.length)) return done();
  // viewportPreview only uses projected bitmaps on large documents.
  // Preparing them on smaller pages displaces the native layers used by the next stroke.
  if(s.canvasWidth*s.canvasHeight<8_000_000)return done();
  const cache=surfaces.layerBitmapCacheRef.current;
  const {width,height}=canvas;
  const cap=layerCacheCapacity(width,height,scene.isEcoMode);
  if(cap<2 || cache.size>cap) return done();
  const solo=s.layers.some(l=>l.solo && l.type!=='folder');
  const projection = () => {
    // Use Canvas2D's exact transform precision before choosing a surface.
    const display=canvas.getContext('2d');
    if(!display || display.isContextLost?.())return;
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
    return page?.matrix ?? matrix;
  };
  const {imageTick,canvasRecoveryKey}=surfaces;
  const {width:panelWidth,height:panelHeight}=rect;
  const eco=globalEcoMode;
  let published=false;
  function valid() {
    const now=store.getState();
    const {scene:next,surfaces:refs}=latest.current;
    const panel=refs.containerRectRef.current;
    return current() && now.layers===s.layers && now.currentFrame===s.currentFrame &&
      now.activeSceneId===s.activeSceneId && now.rotation===s.rotation && now.flipX===s.flipX &&
      now.canvasWidth===s.canvasWidth && now.canvasHeight===s.canvasHeight &&
      !now.infiniteCanvas && !now.cameraViewMode && !now.isPlaying &&
      !(window as Window & {__celsketchDrawing?:boolean}).__celsketchDrawing &&
      canvas.width===width && canvas.height===height && refs.canvasRecoveryKey===canvasRecoveryKey &&
      (!panel || (panel.width===panelWidth && panel.height===panelHeight)) &&
      Math.min(next.graphics.scale,window.devicePixelRatio||1)===dpr &&
      eco===globalEcoMode && next.isEcoMode===scene.isEcoMode &&
      refs.imageTick===imageTick && refs.layerBitmapCacheRef.current===cache && cache.size<=cap;
  }

  // One private surface at a time. Returning from the generator on cancellation
  // releases only unfinished work, leaving complete bases available for reuse.
  function* prepare(): Generator<void,void> {
    let matrix:DOMMatrix | undefined;
    for(let i=s.layers.length-1;i>=0;i--){
      yield;
      const layer=s.layers[i];
      if(layer.type!=='drawing'||!isLayerEffectivelyVisible(layer,s.layers,solo))continue;
      const frame=getEffectiveCelSourceFrame(layer,s.currentFrame);
      if(!frame)continue;
      const strokes=layer.frames[frame];
      if(!(yield* needsSlices(strokes)))continue;
      matrix ??= projection();
      if(!matrix)return;
      const view=viewportLayer(matrix,s.canvasWidth,s.canvasHeight,getInterpolatedLayerTransform(layer,s.currentFrame));
      const prefix=layer.id+':'+frame+':base';
      const key=prefix+view.key;
      const hit=cache.get(key);
      if(hit && hit.strokesRef===strokes && hit.width===width && hit.height===height &&
        hit.canvas.width===width && hit.canvas.height===height &&
        (hit.imgTick===imageTick || independentOfImages(strokes)) &&
        !hit.canvas.getContext('2d')?.isContextLost?.()){
        if(hit.imgTick!==imageTick)hit.imgTick=imageTick;
        continue;
      }

      // Keep the previous viewport for an inverse gesture when capacity allows.
      const previous=Array.from(cache).filter(([id,e])=>id.startsWith(prefix+':') && !e.checkpoint);
      const spare=hit ? [key,hit] as const : previous.length>=2 || cache.size>=cap ? previous[0] : undefined;
      if(!spare && cache.size>=cap)continue;
      if(spare)cache.delete(spare[0]);
      const out=spare?.[1].canvas ?? createBitmapCanvas(cache);
      let complete=false;
      try {
        // Resize only changed axes. Reset a reused, same-sized surface in place.
        const reuse=out.width===width && out.height===height;
        if(out.width!==width)out.width=width;
        if(out.height!==height)out.height=height;
        const ctx=out.getContext('2d');
        if(!ctx || ctx.isContextLost?.())return;
        if(reuse)ctx.reset();
        const skip=view.offscreenBlocks(strokes,width,height);
        const queue:Array<()=>boolean>=[];
        let index=0;
        while(index<strokes.length || queue.length){
          yield;
          if(cache.size>=cap || cache.has(key) || ctx.isContextLost?.())return;
          if(queue.length){
            if(queue[0]())queue.shift();
            continue;
          }
          const count=skip?.(index);
          if(count){index+=count;continue}
          const st=strokes[index++];
          if(canSlice(st))deferredAirbrush.set(ctx,queue);
          try{view.paintCommitted(ctx,st)}finally{deferredAirbrush.delete(ctx)}
        }
        yield;
        if(!valid() || cache.size>=cap || cache.has(key) || ctx.isContextLost?.())return;
        cache.set(key,{canvas:out,width,height,imgTick:imageTick,strokesRef:strokes,
          lastUse:nextBitmapAccessTick(cache),costly:true});
        complete=published=true;
        noteCacheGrowth(cache);
      } finally {
        if(!complete)out.width=out.height=0;
      }
    }
  }

  const steps=prepare();
  const abandon=()=>{steps.return();done()};
  function work():void{
    if(!valid())return abandon();
    const deadline=performance.now()+4;
    try{
      do{
        if(steps.next().done){
          if(published)requestAnimationFrame(done);
          else done();
          return;
        }
      }while(performance.now()<deadline);
    }catch{return abandon()}
    // Normal priority lets animation frames run between slices.
    const scheduler=(globalThis as {scheduler?:{postTask?:(fn:()=>void)=>Promise<void>}}).scheduler;
    if(scheduler?.postTask) void scheduler.postTask(work).catch(abandon);
    else requestAnimationFrame(work);
  }
  work();
}
