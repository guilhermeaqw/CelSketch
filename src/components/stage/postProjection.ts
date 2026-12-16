import { hasActivePostProcess } from '../../utils/postProcessUtils';
import type { paintStageScene } from './paintStageScene';

type Result = ReturnType<typeof paintStageScene>;
const entries = new WeakMap<HTMLCanvasElement, {key:unknown[]; result:Result}>();
const observed = new WeakSet<HTMLCanvasElement>();

// Reuse the stage's own post-process surface only across viewport changes.
// No second backing store. Onion and study overlays stay local to this stage.
export function paintWithPostProjection(paint:typeof paintStageScene, ...args:Parameters<typeof paintStageScene>) {
  const [{scene,surfaces,selection,transformState,gesture,bucket,studyView},ctx,,,draft,snapshot] = args;
  const ref=surfaces.postProcessCanvasRef;
  const previous=ref.current;
  const eligible = !snapshot && !draft && !scene.infiniteCanvas && !scene.isPlaying &&
    !scene.comparingPost && hasActivePostProcess(scene.postProcess) &&
    !scene.hsvPreview && !scene.levelsPreview && !scene.blurPreview &&
    !gesture.liquifySessionRef.current && !bucket.bucketMask && !transformState.transformActive &&
    !transformState.activeTransformHandle && !studyView.study && !selection.selectionPolys?.length;
  const key = eligible ? [
    scene.layers,scene.activeLayerId,scene.currentFrame,scene.canvasWidth,scene.canvasHeight,
    scene.transparentPaper,scene.cameraViewMode,scene.postProcess,scene.lightTable,
    scene.onionSkin,scene.onionPrev,scene.onionNext,scene.isEcoMode,scene.graphics?.filters,scene.graphics?.scale,surfaces.imageTick
  ] : undefined;
  if (previous) {
    const hit=entries.get(previous);
    if (key && hit && hit.key.every((value,i)=>value===key[i]) &&
        previous.getContext('2d') && !previous.getContext('2d')?.isContextLost?.() && previous.width===scene.canvasWidth &&
        previous.height===scene.canvasHeight) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0,0,previous.width,previous.height);
      ctx.clip();
      ctx.drawImage(previous,0,0);
      ctx.restore();
      return hit.result;
    }
    entries.delete(previous);
  }
  const result=paint(...args);
  const canvas=ref.current;
  if (key && result.composed && canvas && canvas.getContext('2d') && !canvas.getContext('2d')?.isContextLost?.()) {
    if (!observed.has(canvas)) {
      canvas.addEventListener('contextrestored',()=>entries.delete(canvas));
      observed.add(canvas);
    }
    entries.set(canvas,{key,result});
  }
  return result;
}
