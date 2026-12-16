import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageTransform } from './useStageTransform';
import type { useStudyPreview } from './useStudyPreview';
import type { useStageRulers } from './useStageRulers';
import type { useStageBucket } from './useStageBucket';
import type { useStageSelection } from './useStageSelection';
import type { useStageCrop } from './useStageCrop';
import { createLayerPainter } from './createLayerPainter';
import { createBandPainter } from './createBandPainter';
import { createOverlayPainter } from './createOverlayPainter';
import { drawStagePaper } from './drawStagePaper';
import { viewportLayer } from '../canvas/infiniteView';
import { beginAdjustmentStack, compositionOrder } from '../../utils/adjustmentStack';
import { bitmapAccessTick, trimComposedBases, cachedLayer } from '../../utils/layerHistoryCache';
import { layerCacheCapacity, playbackCacheLayout } from '../../utils/bitmapBudget';
import { useMemo, useEffect } from 'react';
import { Stroke } from '../../types/harmony';
import { renderStroke } from '../../utils/canvasRenderer';
import { applyPostProcessToCanvas, hasActivePostProcess } from '../../utils/postProcessUtils';
import { applyCameraTransformToCtx, getActiveCameraLayer, getInterpolatedCamera } from '../../utils/cameraUtils';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  gesture: Pick<
    ReturnType<typeof useStrokeSession>,
    | 'draftStrokeRef'
    | 'stabilizerCursorRef'
    | 'isPanning'
    | 'liquifySessionRef'
    | 'isDrawing'
    | 'vanishingPoints'
    | 'shiftLineAxisRef'
    | 'enclosePointsRef'
  >;
  surfaces: ReturnType<typeof useStageSurfaces>;
  transformState: Pick<
    ReturnType<typeof useStageTransform>,
    | 'activeTransformHandle'
    | 'transformActive'
    | 'transformQuad'
    | 'transformSubMode'
    | 'transformOrigStrokes'
    | 'transformCutEraseMask'
    | 'transformOrigBounds'
    | 'mapStrokesToQuad'
  >;
  studyView: Pick<ReturnType<typeof useStudyPreview>, 'editingStudy' | 'study' | 'studyImage'>;
  ruler: Pick<ReturnType<typeof useStageRulers>, 'ellipseRuler' | 'linePreview' | 'lastLinePoint'>;
  bucket: Pick<ReturnType<typeof useStageBucket>, 'bucketMask'>;
  selection: Pick<
    ReturnType<typeof useStageSelection>,
    | 'lassoPoints'
    | 'lassoClosed'
    | 'lassoInverted'
    | 'lassoCursor'
    | 'selectionPolys'
    | 'freeLasso'
    | 'selectionOpModeRef'
  >;
  crop: Pick<ReturnType<typeof useStageCrop>, 'cropRect'>;
};

export function useStagePaint({
  scene,
  gesture,
  surfaces,
  transformState,
  studyView,
  ruler,
  bucket,
  selection,
  crop
}: Inputs) {
  const ordered = useMemo(
    () => compositionOrder(scene.layers.filter((l) => l.type !== 'camera').reverse()),
    [scene.layers]
  );
  const soloActive = useMemo(() => scene.layers.some((l) => l.solo && l.type !== 'folder'), [scene.layers]);
  useEffect(() => {
    // The same immutable stack is painted for every sample of a live stroke.

    const paintStage = (snapshot?: (canvas: HTMLCanvasElement) => void) => {
      const draftStroke = gesture.draftStrokeRef.current;
      const stabilizerCursor = gesture.stabilizerCursorRef.current;
      const canvas = snapshot ? document.createElement('canvas') : surfaces.canvasRef.current;
      const container = surfaces.containerRef.current;
      if (!canvas || !container) return;

      const dpr = Math.min(scene.graphics.scale, window.devicePixelRatio || 1);
      const rect = surfaces.containerRectRef.current || container.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const targetW = Math.floor(rect.width * dpr);
      const targetH = Math.floor(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        canvas.style.width = `${rect.width}px`;
        canvas.style.height = `${rect.height}px`;
      }

      // Never use desynchronized: true on Windows Electron 33 — avoids silent 2D GPU surface loss / blanking!
      const ctx = canvas.getContext('2d', { alpha: !!snapshot });
      if (!ctx) return;
      if (ctx.isContextLost?.()) {
        surfaces.setCanvasRecoveryKey((k) => k + 1);
        return;
      }

      // Only a valid on-screen paint consumes the queued draft. Exports are separate.
      if (!snapshot) surfaces.cancelLivePaint();
      ctx.save();
      try {
        drawStagePaper(ctx, scene, rect, dpr, !!snapshot);
        const worldWidth = scene.canvasWidth,
          worldHeight = scene.canvasHeight;
        const activeCamLayer = getActiveCameraLayer(scene.layers);
        const activeCamState = activeCamLayer ? getInterpolatedCamera(activeCamLayer, scene.currentFrame) : null;
        const isThroughCamera = Boolean(scene.cameraViewMode && activeCamLayer && activeCamState);
        {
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
            surfaces.layerBufferRef.current = document.createElement('canvas');
          }
          const layerBuffer = surfaces.layerBufferRef.current;
          if (layerBuffer.width !== canvasWidth || layerBuffer.height !== canvasHeight) {
            layerBuffer.width = canvasWidth;
            layerBuffer.height = canvasHeight;
          }
          const lctx = layerBuffer.getContext('2d');

          const capacity = layerCacheCapacity(canvasWidth, canvasHeight, scene.isEcoMode);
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
                view ? view.paintCommitted(target, stroke, tint) : renderStroke(target, stroke, tint, 1)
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
            stageCtx = beginAdjustmentStack(destination, scene.layers, canvasWidth, canvasHeight);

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
            const paintRange = createBandPainter(
              { scene, surfaces },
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
            // The adjustment stack is transparent and in document coordinates even
            // when its destination switches to post-processing on pen-up. Keep the
            // same static bands instead of replaying every layer at this transition.
            const isolatedPost =
              useLivePostProcess && stageCtx !== destination && !viewport && !isThroughCamera && !canUsePlaybackCache;
            if (snapshot || scene.isPlaying || (!isolatedPost && (destination !== ctx || useOffscreenStage))) {
              paintRange(stageCtx, 0, ordered.length);
            } else {
              const nativeBands = !viewport && !isThroughCamera && stageCtx === destination && ordered.length >= 3;
              const paintBand: typeof paintRange = (target, start, end) => {
                if (target === stageCtx || viewport || end - start <= capacity || scene.onionSkin || scene.lightTable) {
                  return paintRange(target, start, end);
                }
                const cache = surfaces.layerBitmapCacheRef.current;
                const before = bitmapAccessTick(cache);
                paintRange(target, start, end);
                trimComposedBases(cache, before, bitmapAccessTick(cache));
              };
              surfaces.liveComposition.draw(
                stageCtx,
                ordered,
                scene.activeLayerId,
                nativeBands || !!draftStroke || transformState.transformActive || ordered.length > capacity,
                scene.isEcoMode,
                [
                  canvasWidth,
                  canvasHeight,
                  worldWidth,
                  worldHeight,
                  scene.currentFrame,
                  surfaces.imageTick,
                  soloActive,
                  scene.lightTable,
                  scene.onionSkin,
                  scene.onionPrev,
                  scene.onionNext,
                  viewport?.a,
                  viewport?.b,
                  viewport?.c,
                  viewport?.d,
                  viewport?.e,
                  viewport?.f
                ],
                paintBand,
                stageCtx !== destination,
                nativeBands ? { width: canvasWidth, height: canvasHeight } : undefined
              );
            }
            if (stageCtx !== destination) destination.drawImage(stageCtx.canvas, 0, 0);
            stageCtx = destination;
            stageCtx.restore();

            if (useOffscreenStage && surfaces.postProcessCanvasRef.current) {
              if (useLivePostProcess) {
                applyPostProcessToCanvas(surfaces.postProcessCanvasRef.current, scene.postProcess);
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

          if (viewport) ctx.setTransform(worldTransform);
        }
        if (snapshot) {
          snapshot(canvas);
          return;
        }
        createOverlayPainter(
          { scene, ruler, gesture, transformState, selection, crop },
          { ctx, isThroughCamera, activeCamState, draftStroke, stabilizerCursor, activeCamLayer }
        );
      } finally {
        ctx.restore();
      }
    };
    surfaces.drawStageRef.current = () => paintStage();
    paintStage();
    if (scene.infiniteCanvas) {
      const exportView = (event: Event) => {
        const receive = (event as CustomEvent<(canvas: HTMLCanvasElement) => void>).detail;
        if (typeof receive !== 'function') return;
        paintStage(receive);
      };
      window.addEventListener('celsketch:export-view', exportView);
      return () => window.removeEventListener('celsketch:export-view', exportView);
    }
  }, [
    ruler.ellipseRuler.guide,
    scene.infiniteCanvas,
    scene.transparentPaper,
    scene.paperAlpha,
    bucket.bucketMask,
    scene.bucketBehind,
    surfaces.canvasRecoveryKey,
    scene.canvasWidth,
    scene.canvasHeight,
    scene.layers,
    scene.activeLayerId,
    scene.currentFrame,
    scene.isPlaying,
    scene.zoom,
    scene.panX,
    scene.panY,
    scene.rotation,
    scene.flipX,
    scene.showGrid,
    scene.showCameraFrame,
    scene.showSafeArea,
    scene.cameraViewMode,
    scene.cameraGuides,
    scene.totalFrames,
    scene.lightTable,
    scene.onionSkin,
    scene.onionPrev,
    scene.onionNext,
    scene.brushOpacity,
    scene.activeColor,
    scene.secondaryColor,
    scene.gradientToTransparent,
    scene.brushSmoothing,
    gesture.isDrawing,
    gesture.isPanning,
    selection.lassoPoints,
    selection.lassoClosed,
    selection.lassoInverted,
    selection.lassoCursor,
    scene.activeTool,
    scene.encloseMode,
    scene.cropMode,
    crop.cropRect,
    transformState.transformActive,
    transformState.transformQuad,
    transformState.activeTransformHandle,
    transformState.transformSubMode,
    transformState.transformOrigStrokes,
    transformState.transformCutEraseMask,
    transformState.transformOrigBounds,
    transformState.mapStrokesToQuad,
    surfaces.imageTick,
    surfaces.viewportTick,
    studyView.study,
    studyView.studyImage,
    studyView.editingStudy,
    scene.perspectiveMode,
    scene.symmetryMode,
    scene.symmetrySettings,
    gesture.vanishingPoints,
    scene.hsvPreview,
    scene.levelsPreview,
    scene.blurPreview,
    scene.postProcess,
    scene.comparingPost,
    scene.isEcoMode,
    scene.graphics,
    selection.selectionPolys
  ]);
}
