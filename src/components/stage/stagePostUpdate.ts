/// <reference lib="es2021.weakref" />
import type { paintStageScene } from './paintStageScene';
import type { DrawingLayer } from '../../types/harmony';
import { getEffectiveFrameStrokes } from '../../utils/frameIndex';
import { draftTiles } from '../../tiles/draftRestore';
import { localStack } from '../../tiles/stageTiles';
import type { PostUpdate } from '../../tiles/postRegion';

type Input = Parameters<typeof paintStageScene>[0];
type Entry = { layers: WeakRef<DrawingLayer[]>; key: unknown[]; revision: object };
const history = new WeakMap<HTMLCanvasElement, Entry>();

// Compare immutable layers. One ordinary appended stroke is local even
// through a mask or clipping group. Any other edit needs a complete pass.
function appended(before:DrawingLayer[], after:DrawingLayer[], active:string, frame:number) {
  if(before.length !== after.length) return;
  const index = after.findIndex(l=>l.id===active);
  if(index<0 || after.some((l,i)=>i!==index && l!==before[i])) return;
  const a=before[index], b=after[index];
  if (b.type!=='drawing' || a.id!==active) return;
  for(const k of new Set([...Object.keys(a),...Object.keys(b)]) as Set<keyof DrawingLayer>) {
    if(k!=='frames' && a[k]!==b[k]) return;
  }
  const old=getEffectiveFrameStrokes(a,frame), next=getEffectiveFrameStrokes(b,frame);
  if(next.length!==old.length+1 || !old.every((s,i)=>next[i]===s)) return;
  return next[old.length];
}

export function stagePostUpdate(canvas:HTMLCanvasElement, input:Input, eligible:boolean):PostUpdate|undefined {
  const last=history.get(canvas);
  history.delete(canvas);
  if(!eligible) return;
  const {scene,surfaces,selection,studyView,gesture,transformState,bucket}=input;
  if(scene.infiniteCanvas || scene.cameraViewMode || scene.lightTable || scene.isPlaying ||
     scene.blurPreview || scene.levelsPreview || scene.hsvPreview || selection.selectionPolys?.length ||
     studyView.study || gesture.liquifySessionRef.current || transformState.transformActive ||
     bucket.bucketMask || !localStack(scene.layers)) return;
  const key=[scene.activeSceneId,scene.activeLayerId,scene.currentFrame,canvas.width,canvas.height,
    scene.postProcess,scene.transparentPaper,surfaces.imageTick,scene.isEcoMode,scene.graphics.scale];
  const update:PostUpdate={revision:{}};
  history.set(canvas,{layers:new WeakRef(scene.layers),key,revision:update.revision});
  const before=last?.layers.deref();
  if(before && last && key.every((v,i)=>last.key[i]===v)) {
    const stroke=appended(before,scene.layers,scene.activeLayerId,scene.currentFrame);
    if(stroke) {
      update.previous=last.revision;
      update.dirty=draftTiles(stroke,canvas.width,canvas.height);
    }
  }
  return update;
}
