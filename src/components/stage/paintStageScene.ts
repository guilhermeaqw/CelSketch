import { invalidateSmudgeAppend } from '../../utils/smudgeAppend';
import { viewportPreview } from './viewportPreview';
import { hasPostLayer } from './postProjection';
import { hasNeighborInk } from './onionFrames';
import { applyRegionalPost, beginGlobalRegional, beginStackRegional, blitRegional, clipRegional, type PenUpRegional } from './penUpRegional';
import type { PostUpdate } from '../../tiles/postRegion';
import { invalidateDraft } from '../../tiles/draftRestore';
import { bandAssetsReady } from '../../utils/layerResolver';
import type { SceneInputs } from './sceneInputs';
import { createLayerPainter } from './createLayerPainter';
import { createBandPainter } from './createBandPainter';
import { applyScaledPost, beginAdjustmentStack } from '../../utils/adjustmentStack';
import { bitmapAccessTick, trimComposedBases } from '../../utils/layerHistoryCache';
import type { Stroke, DrawingLayer } from '../../types/harmony';
import { adjustmentsAtFrame, postAtFrame } from '../../utils/frameGlitch.ts';
import { hasActivePostProcess } from '../../utils/postProcessUtils';
import { applyCameraTransformToCtx, getInterpolatedCamera } from '../../utils/cameraUtils';
import { stageFeatures, bandImageTick } from './stageFeatures';
import { createLayerBitmapLookup } from './layerBitmapLookup';
import { capturePlaybackFrame, playbackStageHit } from './playbackStage';
// Paint the artwork only. The caller owns paper, overlays and presentation.
export function paintStageScene(
  inputs: SceneInputs,
  ctx: CanvasRenderingContext2D,
  ordered: DrawingLayer[],
  soloActive: boolean,
  draftStroke: Stroke | null,
  snapshot?: (canvas: HTMLCanvasElement) => void, hasOnion = true, adjustmentClip?: Path2D, paperPreview?: (target:CanvasRenderingContext2D)=>void, seeded = false,
  dirtyRect?: { x: number; y: number; width: number; height: number }
) {
  const { scene, bucket, gesture, transformState, surfaces, selection, studyView } = inputs;
  const { width: targetW, height: targetH } = ctx.canvas;
  const { canvasWidth: worldWidth, canvasHeight: worldHeight } = scene;
  const { camera: activeCamLayer, adjustments } = stageFeatures(scene.layers);
  let partialSurface = false; // regional adjustment: surface exact only inside out
  const activeCamState = activeCamLayer ? getInterpolatedCamera(activeCamLayer, scene.currentFrame) : null;
  const isThroughCamera = Boolean(scene.cameraViewMode && activeCamLayer && activeCamState);
  const worldTransform = ctx.getTransform();
  const reduced = viewportPreview(inputs,!!snapshot,adjustments,worldTransform);
  const screen = reduced || scene.infiniteCanvas;
  const canvasWidth = screen ? targetW : worldWidth, canvasHeight = screen ? targetH : worldHeight;
  if (scene.infiniteCanvas && isThroughCamera && activeCamState) {
    applyCameraTransformToCtx(ctx, activeCamState, worldWidth, worldHeight);
  }
  const viewport = screen ? ctx.getTransform() : null;
  if (viewport) ctx.resetTransform();
  if (!surfaces.layerBufferRef.current) {
    const scratch = document.createElement('canvas');
    scratch.addEventListener('contextrestored', () => { invalidateDraft(scratch); invalidateSmudgeAppend(scratch); });
    surfaces.layerBufferRef.current = scratch;
  }
  const layerBuffer = surfaces.layerBufferRef.current;
  if (layerBuffer.width !== canvasWidth || layerBuffer.height !== canvasHeight) {
    invalidateDraft(layerBuffer);
    layerBuffer.width = canvasWidth;
    layerBuffer.height = canvasHeight;
  }
  const lctx = layerBuffer.getContext('2d');
  const { capacity, getCachedLayerBitmap } = createLayerBitmapLookup({
    scene, surfaces, gesture, ordered, viewport, canvasWidth, canvasHeight, worldWidth, worldHeight
  });
  const globalPost = !scene.comparingPost && hasActivePostProcess(scene.postProcess);
  const useLivePostProcess = globalPost && !transformState.activeTransformHandle;
  const { hit: playbackHitCanvas, capture: canUsePlaybackCache } = playbackStageHit({
    playback: surfaces.playback,
    layers: scene.layers,
    postProcess: scene.postProcess,
    cameraViewMode: scene.cameraViewMode,
    canvasWidth, canvasHeight,
    imageTick: surfaces.imageTick,
    lightTable: scene.lightTable,
    activeLayerId: scene.activeLayerId,
    currentFrame: scene.currentFrame,
    isPlaying: scene.isPlaying,
    snapshot: !!snapshot,
    viewport: !!viewport,
    transparentPaper: scene.transparentPaper,
    comparingPost: scene.comparingPost,
    draftStroke: !!draftStroke,
    transformActive: transformState.transformActive,
    liquifyActive: !!gesture.liquifySessionRef.current,
    previewActive: !!(scene.hsvPreview || scene.levelsPreview || scene.blurPreview),
    hasOnion,
    studyActive: !!studyView.study
  });
  if (playbackHitCanvas) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, canvasWidth, canvasHeight);
    ctx.clip();
    ctx.drawImage(playbackHitCanvas, 0, 0, canvasWidth, canvasHeight);
    ctx.restore();
  } else if (lctx) {
    let stageCtx: CanvasRenderingContext2D = ctx;
    const useOffscreenStage = useLivePostProcess || canUsePlaybackCache;
    let regional: PenUpRegional | undefined, postUpdate: PostUpdate | undefined;
    let restoreRing: (() => void) | undefined;
    const groupRelease = !draftStroke && !!dirtyRect && !!scene.eraseIds;
    if (useOffscreenStage) {
      const ppCanvas = surfaces.postProcessCanvasRef.current ??= document.createElement('canvas');
      if (ppCanvas.width !== canvasWidth || ppCanvas.height !== canvasHeight) {
        ppCanvas.width = canvasWidth;
        ppCanvas.height = canvasHeight;
      }
      const ppCtx = ppCanvas.getContext('2d');
      if (ppCtx) {
        ppCtx.setTransform(1, 0, 0, 1, 0, 0);
        if (useLivePostProcess && !reduced) {
          ({ regional, postUpdate, restoreRing } = beginGlobalRegional(ppCanvas, inputs,
            !snapshot && !hasOnion && !draftStroke, !snapshot && !hasOnion && !draftStroke && !viewport && !isThroughCamera, canvasWidth, canvasHeight));
        }
        stageCtx = ppCtx;
      }
    }
    const stack = beginStackRegional(inputs, {
      regional, draftStroke, adjustments, snapshot, hasOnion, globalPost,
      viewport, useOffscreenStage, dirtyRect, adjustmentClip, seeded,
      width: canvasWidth, height: canvasHeight
    });
    regional = stack.regional;
    if ((draftStroke || groupRelease) && globalPost && regional) postUpdate = { revision:{}, dirty:regional.rects.dirty };
    partialSurface = stack.partialSurface;
    const { inkRegion, region } = stack;
    if (useOffscreenStage && stageCtx !== ctx) {
      const r = regional?.rects.work ?? { x:0, y:0, width:canvasWidth, height:canvasHeight };
      stageCtx.clearRect(r.x,r.y,r.width,r.height);
      stageCtx.fillStyle = '#fff';
      if (!scene.transparentPaper) stageCtx.fillRect(r.x,r.y,r.width,r.height);
    }
    stageCtx.save();
    stageCtx.beginPath();
    if (reduced) stageCtx.setTransform(worldTransform);
    stageCtx.rect(0,0,reduced ? worldWidth : canvasWidth,reduced ? worldHeight : canvasHeight);
    if (reduced) stageCtx.resetTransform();
    stageCtx.clip();
    if (!viewport && isThroughCamera && activeCamState) {
      applyCameraTransformToCtx(stageCtx, activeCamState, canvasWidth, canvasHeight);
    }
    if (!studyView.editingStudy && studyView.study && studyView.studyImage) {
      stageCtx.save();
      if (viewport) stageCtx.setTransform(viewport);
      stageCtx.globalAlpha = studyView.study.opacity;
      stageCtx.drawImage(
        studyView.studyImage,
        studyView.study.x - studyView.study.size / 2,
        studyView.study.y - studyView.study.size / 2,
        studyView.study.size,
        studyView.study.size
      );
      stageCtx.restore();
    }
    const destination = stageCtx;
    if (adjustments) {
      const owned = !useOffscreenStage && !viewport && !scene.cameraViewMode &&
        !hasActivePostProcess(scene.postProcess) && hasPostLayer(scene.layers);
      stageCtx = beginAdjustmentStack(destination, scene.layers, canvasWidth, canvasHeight,
        owned ? surfaces.postProcessCanvasRef : undefined, !!region || !!regional);
    }
    const clippedStack = stageCtx !== destination && region;
    const clip = clippedStack && !inkRegion && !regional && !viewport ? dirtyRect : undefined;
    if (clippedStack || regional) stageCtx.save();
    try {
      if (regional) clipRegional(stageCtx, regional, stageCtx !== destination);
      else if (clippedStack) {
        stageCtx.clip(clippedStack);
        if (clip) stageCtx.clearRect(clip.x,clip.y,clip.width,clip.height);
        else stageCtx.clearRect(0,0,canvasWidth,canvasHeight);
      }
      // A retained surface must stay complete outside the screen clip.
      const retainedSurface = (!draftStroke || globalPost || !region) && !!dirtyRect && !regional && !inkRegion &&
        (useOffscreenStage || adjustments);
      const segmentRegion = regional ? regional.rects.work
        : retainedSurface ? undefined
        : !viewport && !reduced && !snapshot &&
        !scene.isPlaying && !transformState.transformActive ? dirtyRect : undefined;
      const drawRawLayer = createLayerPainter(
        { scene, bucket, gesture, transformState, surfaces, selection },
        {
          ordered, eraseRegion: segmentRegion,
          coldRegion: !!scene.eraseIds && (draftStroke?.tool === 'eraser' || groupRelease) &&
            ordered.length > capacity && !viewport && !snapshot && !scene.lightTable && !hasOnion &&
            !transformState.transformActive && !gesture.liquifySessionRef.current,
          snapshot,
          draftStroke,
          viewport,
          worldWidth,
          worldHeight,
          getCachedLayerBitmap,
          lctx,
          canvasWidth,
          canvasHeight,
          layerBuffer
        }
      );
      const deferPost = !!transformState.activeTransformHandle;
      const paintRange = createBandPainter(
        { scene, surfaces, deferPost,
          postRegion: regional ? { dirty: regional.rects.dirty, halo: regional.rects.halo, suffixHalo: regional.suffixHalo } : undefined },
        {
          ordered: adjustments ? adjustmentsAtFrame(ordered, scene.currentFrame) : ordered,
          canvasWidth,
          canvasHeight,
          drawRawLayer,
          soloActive,
          snapshot,
          getCachedLayerBitmap,
          viewport,
          worldWidth,
          worldHeight
        }
      );
      const nativePost = useLivePostProcess && !viewport && !isThroughCamera && !canUsePlaybackCache;
      const targets = transformState.transformOrigStrokes?.items;
      const repaintAll = groupRelease || (scene.eraseIds && draftStroke?.tool === 'eraser') || transformState.transformActive && (transformState.transformCuts ||
        (targets && (targets.size > 1 || !targets.has(scene.activeLayerId))));
      const bandSafe = regional && !globalPost && stageCtx !== destination && !viewport &&
        ordered.every((layer,i)=>!layer.adjustment || !layer.postProcess ||
          i===ordered.length-1 || (!layer.clippingMask && ordered.slice(i+1).every(l=>l.adjustment&&l.postProcess&&!l.clippingMask)));
      if ((regional && !bandSafe) || repaintAll || snapshot || scene.isPlaying || (!nativePost && (destination !== ctx || useOffscreenStage))) {
        paintRange(stageCtx, 0, ordered.length, segmentRegion);
      } else {
        const nativeBands = !viewport && !isThroughCamera && stageCtx === destination && ordered.length >= 3;
        const backdrop = (nativeBands || reduced) && paperPreview && !adjustments && !studyView.study && !hasOnion &&
          !scene.lightTable && !globalPost && !scene.comparingPost && ordered.some((l,i)=>l.id===scene.activeLayerId && !l.clippingMask && !ordered[i+1]?.clippingMask && (i===ordered.length-1 || (nativeBands && i>=12))) &&
          !ordered.some(l=>l.maskLayerId === scene.activeLayerId || l.solo) && ordered.some(l=>l.blendMode && l.blendMode !== 'source-over');
        const paintBand: typeof paintRange = (target, start, end) => {
          if (backdrop && target !== stageCtx && start === 0) { target.save(); paperPreview(target); target.restore(); }
          if (target === stageCtx || viewport || end - start <= capacity || hasOnion || scene.lightTable) {
            return paintRange(target, start, end, target === stageCtx ? segmentRegion : undefined);
          }
          const cache = surfaces.layerBitmapCacheRef.current;
          const before = bitmapAccessTick(cache);
          paintRange(target, start, end);
          trimComposedBases(cache, before, bitmapAccessTick(cache), capacity);
        };
        const anchor = nativeBands && !draftStroke && !transformState.transformActive && !hasOnion &&
          !scene.lightTable && !bucket.bucketMask && !gesture.liquifySessionRef.current &&
          !scene.hsvPreview && !scene.levelsPreview && !scene.blurPreview && scene.layers.some(l=>l.id===scene.activeLayerId && l.type==='folder')
          ? surfaces.liveComposition.folderAnchor(ordered) : undefined;
        surfaces.liveComposition.draw(
          stageCtx,
          ordered,
          anchor ?? scene.activeLayerId,
          reduced || nativeBands || !!draftStroke || transformState.transformActive || ordered.length > capacity ||
          (adjustments && !viewport && !globalPost && !hasOnion && !scene.lightTable && ordered.length >= 12),
          scene.isEcoMode,
          [
            canvasWidth, canvasHeight, worldWidth, worldHeight,
            scene.currentFrame,
            nativeBands && !hasOnion && !scene.lightTable && !adjustments
              ? bandImageTick(ordered, scene.activeLayerId, scene.currentFrame, surfaces.imageTick) : surfaces.imageTick,
            soloActive,
            adjustments && scene.transparentPaper, scene.lightTable,
            scene.onionSkin,
            scene.onionPrev,
            scene.onionNext,
            viewport?.a, viewport?.b, viewport?.c, viewport?.d, viewport?.e, viewport?.f,
            !!backdrop, scene.showGrid, scene.paperAlpha, scene.transparentPaper
          ],
          paintBand,
          stageCtx !== destination || !!backdrop,
          nativeBands && !backdrop ? { width: canvasWidth, height: canvasHeight, globalPost,
            share: scene.lightTable || adjustments ? undefined :
              { layers: scene.layers, frame: scene.currentFrame, ready: (layer,frame) => bandAssetsReady(layer,frame) &&
                !(hasOnion && hasNeighborInk(layer,frame,scene.onionPrev,scene.onionNext)) } } : undefined, regional?.rects.work ?? clip
        );
      }
    } finally {
      if (clippedStack || regional) stageCtx.restore();
    }
    if (stageCtx !== destination) {
      if (regional) blitRegional(destination, stageCtx.canvas, regional, canvasWidth, canvasHeight);
      else destination.drawImage(stageCtx.canvas, 0, 0);
    }
    stageCtx = destination;
    stageCtx.restore();
    if (useOffscreenStage && surfaces.postProcessCanvasRef.current) {
      if (useLivePostProcess) {
        const target = surfaces.postProcessCanvasRef.current;
        const post = postAtFrame(scene.postProcess, scene.currentFrame);
        if (reduced) applyScaledPost(target, post, Math.hypot(worldTransform.a, worldTransform.b));
        else applyRegionalPost(target, post, regional, postUpdate, restoreRing, scene.layers, canvasWidth, canvasHeight);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, canvasWidth, canvasHeight);
      ctx.clip();
      ctx.drawImage(surfaces.postProcessCanvasRef.current, 0, 0);
      ctx.restore();
      if (canUsePlaybackCache) {
        capturePlaybackFrame(surfaces.playback, scene.currentFrame,
          surfaces.postProcessCanvasRef.current, canvasWidth, canvasHeight, !scene.graphics.playbackCache);
      }
    }
  }
  const composed = !!lctx && !lctx.isContextLost?.();
  if (viewport) ctx.setTransform(worldTransform);
  return { composed, isThroughCamera, activeCamState, activeCamLayer, partialSurface };
}
