/// <reference lib="es2021.weakref" />
import type { paintStageScene } from './paintStageScene';
import type { Stroke, DrawingLayer } from '../../types/harmony';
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
     bucket.bucketMask || !localStack(scene.layers, true)) return;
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

type Preview = { layers: WeakRef<DrawingLayer[]>; key: unknown[]; area: NonNullable<ReturnType<typeof draftTiles>>; screenOnly: boolean };
const drafts = new WeakMap<HTMLCanvasElement, Preview>();

// Only keep metadata. A shortened final stroke must also erase the old preview tip.
export function finishDraftRegion(canvas: HTMLCanvasElement | null, input: Input,
  draft: Stroke | null, eligible: boolean, clipped: boolean, seeded = false) {
  const area = finishDraftRect(canvas, input, draft, eligible, clipped, seeded);
  if (!area) return;
  const path = new Path2D();
  path.rect(area.x, area.y, area.width, area.height);
  return path;
}

// Same pen-up dirty detection as finishDraftRegion, as a rectangle: the
// union of the draft footprint and the committed stroke footprint.
export function finishDraftRect(canvas: HTMLCanvasElement | null, input: Input,
  draft: Stroke | null, eligible: boolean, clipped: boolean, seeded = false, screenClip = false) {
  if (!canvas) return;
  const prior = drafts.get(canvas);
  drafts.delete(canvas);
  const {scene:s, surfaces, transformState, selection, bucket, gesture, studyView} = input;
  if (!eligible || s.isPlaying || s.lightTable || s.cameraViewMode || s.infiniteCanvas ||
      s.comparingPost || s.blurPreview || s.hsvPreview || s.levelsPreview || studyView.study ||
      transformState.transformActive || gesture.liquifySessionRef.current || selection.selectionPolys?.length ||
      bucket.bucketMask || s.symmetryMode !== 'none' || s.canvasWidth !== canvas.width ||
      s.canvasHeight !== canvas.height || !localStack(s.layers,true)) return;
  const key = [s.activeSceneId,s.activeLayerId,s.currentFrame,canvas.width,canvas.height,
    s.transparentPaper,surfaces.imageTick,surfaces.canvasRecoveryKey,s.isEcoMode,s.graphics.scale];
  const before = prior?.layers.deref();
  const match = prior && before && key.every((v,i)=>v===prior.key[i]);
  const mark = draft ?? (match && appended(before,s.layers,s.activeLayerId,s.currentFrame));
  if (!mark) return;
  const area = draftTiles(mark,canvas.width,canvas.height);
  if (!area) return;
  // A previous regional commit can leave a valid screen but a partial
  // offscreen projection. Track the ink for release without authorizing
  // a narrower document clip during the stroke.
  const screenOnly = !!draft && clipped && !seeded &&
    (!match || before !== s.layers || !!prior?.screenOnly);
  if ((screenOnly || (!draft && prior?.screenOnly)) && !screenClip) return;
  if (prior && match && (!draft || clipped)) {
    const a = prior.area;
    const right = Math.max(a.x+a.width,area.x+area.width);
    const bottom = Math.max(a.y+a.height,area.y+area.height);
    area.x = Math.min(a.x,area.x);
    area.y = Math.min(a.y,area.y);
    area.width = right-area.x;
    area.height = bottom-area.y;
  }
  if (draft) {
    drafts.set(canvas,{layers:new WeakRef(s.layers),key,area,screenOnly});
    // The screen clip is anchored at zero at fractional zoom. The owned
    // projection is already in document pixels, so only repaint the ink.
    if (!clipped || screenOnly) return;
  }
  return area;
}
