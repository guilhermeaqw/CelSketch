import { bandAssetsReady, isLayerEffectivelyVisible } from '../../utils/layerResolver';
import { hasActivePostProcess } from '../../utils/postProcessUtils';
import type { paintStageScene } from './paintStageScene';

type Result = ReturnType<typeof paintStageScene>;
const entries = new WeakMap<HTMLCanvasElement, {key:unknown[]; result:Result}>();
type Signature = Pick<Parameters<typeof paintStageScene>[0]['scene'],'layers'|'activeSceneId'|'currentFrame'|'canvasWidth'|'canvasHeight'|'postProcess'>;
const mounted = new Set<{current: HTMLCanvasElement|null}>();
const clean = new WeakMap<HTMLCanvasElement,Signature>();
export function exposePost(ref:{current: HTMLCanvasElement|null}) {
  mounted.add(ref);
  return ()=>{mounted.delete(ref);};
}

// A borrowed surface is valid only for the synchronous copy. No canvas
// is retained by the Navigator or by the history of immutable layer arrays.
export function borrowPost(s:Signature) {
  for (const ref of mounted) {
    const c=ref.current;
    if (!c || !entries.has(c)) continue;
    const e=clean.get(c);
    if (e && e.activeSceneId===s.activeSceneId && e.layers===s.layers &&
        e.currentFrame===s.currentFrame && e.postProcess===s.postProcess &&
        c.width===s.canvasWidth && c.height===s.canvasHeight &&
        usable(c)) return c;
  }
}
// A layer pass already renders to an isolated canvas. Keep that exact
// surface for the stage instead of allocating a second full document copy.
const layered = new WeakMap<Signature['layers'], boolean>();
export function hasPostLayer(layers: Signature['layers']) {
  const cached = layered.get(layers);
  if (cached !== undefined) return cached;
  const active = layers.some(l => l.visible && l.adjustment && !l.clippingMask &&
    (l.effects?.blur || l.effects?.curvePoints?.length || (l.effects?.curveMid ?? 128)!==128 ||
      (!!l.postProcess && hasActivePostProcess(l.postProcess))));
  layered.set(layers, active);
  return active;
}
function usable(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  return !!ctx && !ctx.isContextLost?.();
}
const observed = new WeakSet<HTMLCanvasElement>();

// Reuse the stage's own post-process surface only across viewport changes.
// No second backing store. Onion and study overlays stay local to this stage.
export function paintWithPostProjection(paint:typeof paintStageScene, ...args:Parameters<typeof paintStageScene>) {
  const [{scene,surfaces,selection,transformState,gesture,bucket,studyView},ctx,,,draft,snapshot] = args;
  const ref=surfaces.postProcessCanvasRef;
  const previous=ref.current;
  const eligible = !snapshot && !draft && !scene.infiniteCanvas && !scene.isPlaying &&
    !scene.comparingPost && (hasActivePostProcess(scene.postProcess) || (hasPostLayer(scene.layers) && !scene.cameraViewMode)) &&
    !scene.hsvPreview && !scene.levelsPreview && !scene.blurPreview &&
    !gesture.liquifySessionRef.current && !bucket.bucketMask && !transformState.transformActive &&
    !transformState.activeTransformHandle && !studyView.study && (!selection.selectionPolys?.length ||
      (!scene.cameraViewMode && !scene.cropMode && hasPostLayer(scene.layers)));
  const target = scene.lightTable || scene.onionSkin ? scene.activeLayerId : null;
  const key = eligible ? [
    scene.layers,target,scene.currentFrame,scene.canvasWidth,scene.canvasHeight,
    scene.transparentPaper,scene.cameraViewMode,scene.postProcess,scene.lightTable,
    scene.onionSkin,scene.onionSkin && scene.onionPrev,scene.onionSkin && scene.onionNext,
    scene.isEcoMode,scene.graphics?.filters,scene.graphics?.scale,surfaces.imageTick
  ] : undefined;
  if (previous) {
    const hit=entries.get(previous);
    if (key && hit && hit.key.every((value,i)=>value===key[i]) &&
        usable(previous) && previous.width===scene.canvasWidth &&
        previous.height===scene.canvasHeight) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0,0,previous.width,previous.height);
      ctx.clip();
      ctx.drawImage(previous,0,0);
      ctx.restore();
      return hit.result;
    }
    // A first clipped dab may inherit the verified, full document projection.
    if (draft && args[7] && hit && clean.has(previous) && usable(previous)) {
      const prior = clean.get(previous)!;
      args[9] = prior.layers === scene.layers && prior.activeSceneId === scene.activeSceneId &&
        prior.currentFrame === scene.currentFrame && hit.key[1] === target &&
        hit.key[5] === scene.transparentPaper && hit.key[hit.key.length-1] === surfaces.imageTick;
    }
    entries.delete(previous);
    clean.delete(previous);
  }
  const result=paint(...args);
  const canvas=ref.current;
  // A regional adjustment pass leaves the surface exact only inside its
  // output rect; never serve it later as a full projection.
  if (result.partialSurface && canvas) {
    entries.delete(canvas);
    clean.delete(canvas);
  }
  if (key && result.composed && !result.partialSurface && canvas && usable(canvas)) {
    if (!observed.has(canvas)) {
      canvas.addEventListener('contextrestored',()=>entries.delete(canvas));
      observed.add(canvas);
    }
    entries.set(canvas,{key,result});
    if (args[6]===false && !scene.lightTable && !scene.cameraViewMode &&
        projectionReady(scene.layers,scene.currentFrame)) {
      const {activeSceneId,layers,currentFrame,canvasWidth,canvasHeight,postProcess}=scene;
      clean.set(canvas,{activeSceneId,layers,currentFrame,canvasWidth,canvasHeight,postProcess});
    }
  }
  return result;
}

// Images in hidden folders can stay unloaded. A hidden mask source, however,
// may still contribute to a visible layer, so it must pass the asset check.
export function projectionReady(layers:Signature['layers'],frame:number) {
  let masks:Set<string>|undefined;
  let solo:boolean|undefined;
  for(const layer of layers) {
    if (bandAssetsReady(layer,frame)) continue;
    solo ??= layers.some(l=>l.type!=='folder' && l.solo);
    if(isLayerEffectivelyVisible(layer,layers,solo))return false;
    if(!masks) {
      masks=new Set();
      for(const source of layers) if(source.maskLayerId)masks.add(source.maskLayerId);
    }
    if(masks.has(layer.id))return false;
  }
  return true;
}
