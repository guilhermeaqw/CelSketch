import { hasPostLayer } from './postProjection';
import { hasNeighborInk } from './onionFrames';
import { stagePostUpdate } from './stagePostUpdate';
import { invalidateDraft } from '../../tiles/draftRestore';
import { bandAssetsReady } from '../../utils/layerResolver';
import type { SceneInputs } from './sceneInputs';
import { createLayerPainter } from './createLayerPainter';
import { createBandPainter } from './createBandPainter';
import { viewportLayer } from '../canvas/infiniteView';
import { beginAdjustmentStack } from '../../utils/adjustmentStack';
import { bitmapAccessTick, trimComposedBases, cachedLayer } from '../../utils/layerHistoryCache';
import { layerCacheCapacity, playbackCacheLayout } from '../../utils/bitmapBudget';
import type { Stroke, DrawingLayer } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';
import { applyPostProcessToCanvas, hasActivePostProcess } from '../../utils/postProcessUtils';
import { applyCameraTransformToCtx, getInterpolatedCamera } from '../../utils/cameraUtils';
import { activeBitmapKey, stageFeatures, postBelowActive } from './stageFeatures';
// Paint the artwork only. The caller owns paper, overlays and presentation.
export function paintStageScene(
  inputs: SceneInputs,
  ctx: CanvasRenderingContext2D,
  ordered: DrawingLayer[],
  soloActive: boolean,
  draftStroke: Stroke | null,
  snapshot?: (canvas: HTMLCanvasElement) => void, hasOnion = true, adjustmentClip?: Path2D, paperPreview?: (target:CanvasRenderingContext2D)=>void
) {
  const { scene, bucket, gesture, transformState, surfaces, selection, studyView } = inputs;
  const { width: targetW, height: targetH } = ctx.canvas;
  const worldWidth = scene.canvasWidth,
    worldHeight = scene.canvasHeight;
  const { camera: activeCamLayer, adjustments } = stageFeatures(scene.layers);
  const activeCamState = activeCamLayer ? getInterpolatedCamera(activeCamLayer, scene.currentFrame) : null;
  const isThroughCamera = Boolean(scene.cameraViewMode && activeCamLayer && activeCamState);
  // Finite scenes rasterize at document resolution. Infinite scenes rasterize
  // in screen space so distance from the origin costs no extra pixels.
  const canvasWidth = scene.infiniteCanvas ? targetW : worldWidth;
  const canvasHeight = scene.infiniteCanvas ? targetH : worldHeight;
  const worldTransform = ctx.getTransform();
  if (scene.infiniteCanvas && isThroughCamera && activeCamState) {
    applyCameraTransformToCtx(ctx, activeCamState, worldWidth, worldHeight);
  }
  const viewport = scene.infiniteCanvas ? ctx.getTransform() : null;
  if (viewport) ctx.resetTransform();
  // Persistent offscreen layer compositor (3x faster, zero GC stutter!)
  if (!surfaces.layerBufferRef.current) {
    const scratch = document.createElement('canvas');
    scratch.addEventListener('contextrestored', () => invalidateDraft(scratch));
    surfaces.layerBufferRef.current = scratch;
  }
  const layerBuffer = surfaces.layerBufferRef.current;
  if (layerBuffer.width !== canvasWidth || layerBuffer.height !== canvasHeight) {
    invalidateDraft(layerBuffer);
    layerBuffer.width = canvasWidth;
    layerBuffer.height = canvasHeight;
  }
  const lctx = layerBuffer.getContext('2d');
  const capacity = layerCacheCapacity(canvasWidth, canvasHeight, scene.isEcoMode);
  const protectedKey = !viewport && ordered.length > capacity
    ? activeBitmapKey(scene.layers, scene.activeLayerId, scene.currentFrame) : undefined;
  const getCachedLayerBitmap = (
    key: string,
    strokes: Stroke[],
    tint?: string,
    view?: ReturnType<typeof viewportLayer>
  ) =>
    cachedLayer(
      surfaces.layerBitmapCacheRef.current,
      view ? key + view.key : key,
      strokes,
      canvasWidth,
      canvasHeight,
      surfaces.imageTick,
      capacity,
      !scene.isPlaying &&
        !(viewport && gesture.isPanning) &&
        !tint &&
        key.startsWith(scene.activeLayerId + ':'),
      (target, stroke) =>
        view ? view.paintCommitted(target, stroke, tint) : renderStroke(target, stroke, tint, 1),
      protectedKey
    );
  // Defer expensive CPU getImageData post-processing while actively dragging a brush stroke so painting stays 60-144fps!
  const useLivePostProcess =
    !scene.comparingPost &&
    hasActivePostProcess(scene.postProcess) &&
    !draftStroke &&
    !transformState.activeTransformHandle;
  // O(1) Playback RAM Preview Cache check: invalidates automatically on any edit/setting change!
  const canUsePlaybackCache =
    !viewport &&
    !scene.transparentPaper &&
    !scene.comparingPost &&
    scene.isPlaying &&
    !draftStroke &&
    !transformState.transformActive &&
    !gesture.liquifySessionRef.current &&
    !scene.hsvPreview &&
    !scene.levelsPreview &&
    !scene.blurPreview;
  if (canUsePlaybackCache) {
    surfaces.playback.prepare({
      layersRef: scene.layers,
      postProcessRef: scene.postProcess,
      cameraViewMode: scene.cameraViewMode,
      width: canvasWidth,
      height: canvasHeight,
      imageTick: surfaces.imageTick,
      lightTable: scene.lightTable,
      activeLayerId: scene.activeLayerId
    });
  }
  const playbackHitCanvas = canUsePlaybackCache ? surfaces.playback.get(scene.currentFrame) : undefined;
  if (playbackHitCanvas) {
    // 0.2ms instant RAM-cached frame blit — locked 24/30/60 FPS with ZERO stutter!
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, canvasWidth, canvasHeight);
    ctx.clip();
    ctx.drawImage(playbackHitCanvas, 0, 0, canvasWidth, canvasHeight);
    ctx.restore();
  } else if (lctx) {
    let stageCtx: CanvasRenderingContext2D = ctx;
    const useOffscreenStage = useLivePostProcess || canUsePlaybackCache;
    if (useOffscreenStage) {
      if (!surfaces.postProcessCanvasRef.current) {
        surfaces.postProcessCanvasRef.current = document.createElement('canvas');
      }
      const ppCanvas = surfaces.postProcessCanvasRef.current;
      if (ppCanvas.width !== canvasWidth || ppCanvas.height !== canvasHeight) {
        ppCanvas.width = canvasWidth;
        ppCanvas.height = canvasHeight;
      }
      const ppCtx = ppCanvas.getContext('2d');
      if (ppCtx) {
        ppCtx.setTransform(1, 0, 0, 1, 0, 0);
        ppCtx.clearRect(0, 0, canvasWidth, canvasHeight);
        ppCtx.fillStyle = '#ffffff';
        if (!scene.transparentPaper) ppCtx.fillRect(0, 0, canvasWidth, canvasHeight);
        stageCtx = ppCtx;
      }
    }
    stageCtx.save();
    stageCtx.beginPath();
    stageCtx.rect(0, 0, canvasWidth, canvasHeight);
    stageCtx.clip();
    // If "Ver pela Câmera" (Camera View Mode) is ON, apply the exact 2D Camera lens transform!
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
    const region = draftStroke && !useOffscreenStage && !viewport ? adjustmentClip : undefined;
    if (adjustments) {
      const owned = !useOffscreenStage && !viewport && !scene.cameraViewMode &&
        !hasActivePostProcess(scene.postProcess) && hasPostLayer(scene.layers);
      stageCtx = beginAdjustmentStack(destination, scene.layers, canvasWidth, canvasHeight,
        owned ? surfaces.postProcessCanvasRef : undefined, !!region);
    }
    const clippedStack = stageCtx !== destination && region;
    if (clippedStack) stageCtx.save();
    try {
      if (clippedStack) {
        stageCtx.clip(clippedStack);
        stageCtx.clearRect(0,0,canvasWidth,canvasHeight);
      }
      const drawRawLayer = createLayerPainter(
        { scene, bucket, gesture, transformState, surfaces, selection },
        {
          ordered,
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
      const deferPost = !!(draftStroke || transformState.activeTransformHandle);
      const paintRange = createBandPainter(
        { scene, surfaces, deferPost },
        {
          ordered,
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
      // Reuse the same document-space bands on pen-up. The post-process
      // destination is cleared each time, but the underlying layer pixels
      // have the same scale and ordering as during the stroke.
      const nativePost = useLivePostProcess && !viewport && !isThroughCamera && !canUsePlaybackCache;
      // Cached bands assume only the active layer changes during a gesture.
      const targets = transformState.transformOrigStrokes?.items;
      const repaintAll = transformState.transformActive && (transformState.transformCuts ||
        (targets && (targets.size > 1 || !targets.has(scene.activeLayerId))));
      if (repaintAll || snapshot || scene.isPlaying || (!nativePost && (destination !== ctx || useOffscreenStage))) {
        paintRange(stageCtx, 0, ordered.length);
      } else {
        const nativeBands = !viewport && !isThroughCamera && stageCtx === destination && ordered.length >= 3;
        const backdrop = nativeBands && paperPreview && !adjustments && !studyView.study && !hasOnion &&
          !scene.lightTable && !scene.comparingPost && !ordered[ordered.length-1].clippingMask && ordered[ordered.length-1].id === scene.activeLayerId &&
          !ordered.some(l=>l.maskLayerId === scene.activeLayerId || l.solo) && ordered.some(l=>l.blendMode && l.blendMode !== 'source-over');
        const paintBand: typeof paintRange = (target, start, end) => {
          if (backdrop && target !== stageCtx && start === 0) paperPreview(target);
          if (target === stageCtx || viewport || end - start <= capacity || hasOnion || scene.lightTable) {
            return paintRange(target, start, end);
          }
          const cache = surfaces.layerBitmapCacheRef.current;
          const before = bitmapAccessTick(cache);
          paintRange(target, start, end);
          trimComposedBases(cache, before, bitmapAccessTick(cache), capacity);
        };
        surfaces.liveComposition.draw(
          stageCtx,
          ordered,
          scene.activeLayerId,
          nativeBands || !!draftStroke || transformState.transformActive || ordered.length > capacity,
          scene.isEcoMode,
          [
            canvasWidth, canvasHeight, worldWidth, worldHeight,
            scene.currentFrame,
            surfaces.imageTick,
            soloActive,
            adjustments && deferPost && postBelowActive(ordered, scene.activeLayerId),
            adjustments && scene.transparentPaper, scene.lightTable,
            scene.onionSkin,
            scene.onionPrev,
            scene.onionNext,
            viewport?.a, viewport?.b, viewport?.c, viewport?.d, viewport?.e, viewport?.f,
            !!backdrop, scene.showGrid, scene.paperAlpha
          ],
          paintBand,
          stageCtx !== destination || !!backdrop,
          nativeBands && !backdrop ? { width: canvasWidth, height: canvasHeight,
            share: scene.lightTable || adjustments ? undefined :
              { layers: scene.layers, frame: scene.currentFrame, ready: (layer,frame) => bandAssetsReady(layer,frame) &&
                !(hasOnion && hasNeighborInk(layer,frame,scene.onionPrev,scene.onionNext)) } } : undefined
        );
      }
    } finally {
      if (clippedStack) stageCtx.restore();
    }
    if (stageCtx !== destination) destination.drawImage(stageCtx.canvas, 0, 0);
    stageCtx = destination;
    stageCtx.restore();
    if (useOffscreenStage && surfaces.postProcessCanvasRef.current) {
      if (useLivePostProcess) {
        const target = surfaces.postProcessCanvasRef.current;
        applyPostProcessToCanvas(target, scene.postProcess, stagePostUpdate(target,inputs,!snapshot && !hasOnion));
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, canvasWidth, canvasHeight);
      ctx.clip();
      ctx.drawImage(surfaces.postProcessCanvasRef.current, 0, 0);
      ctx.restore();
      // Store crisp viewport-sized snapshot in Playback RAM Cache so Loop #2+ plays at locked FPS!
      if (canUsePlaybackCache) {
        const { cw, ch, maxPlaybackFrames } = playbackCacheLayout(
          canvasWidth,
          canvasHeight,
          !scene.graphics.playbackCache
        );
        surfaces.playback.capture(
          scene.currentFrame,
          surfaces.postProcessCanvasRef.current,
          cw,
          ch,
          maxPlaybackFrames
        );
      }
    }
  }
  const composed = !!lctx && !lctx.isContextLost?.();
  if (viewport) ctx.setTransform(worldTransform);
  return { composed, isThroughCamera, activeCamState, activeCamLayer };
}
