import type { useStageScene } from './useStageScene';
import type { useStageSurfaces } from './useStageSurfaces';
import type { createLayerPainter } from './createLayerPainter';
import { viewportLayer } from '../canvas/infiniteView';
import { applyAdjustment } from '../../utils/adjustmentStack';
import { onionFrames } from './onionFrames';
import { Stroke, type DrawingLayer } from '../../types/harmony';
import {
  isLayerEffectivelyVisible,
  getInterpolatedLayerTransform,
  withLayerMasks
} from '../../utils/canvasRenderer';
type Inputs = {
  deferPost?: boolean;
  scene: Pick<
    ReturnType<typeof useStageScene>,
    'layers' | 'transparentPaper' | 'currentFrame' | 'onionSkin' | 'isPlaying' | 'onionPrev' | 'onionNext'
  >;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'clipGroupCanvasRef' | 'clipBlendScratchRef'>;
};

export function createBandPainter(
  { scene, surfaces, deferPost }: Inputs,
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
  }: {
    ordered: DrawingLayer[];
    canvasWidth: number;
    canvasHeight: number;
    drawRawLayer: ReturnType<typeof createLayerPainter>;
    soloActive: boolean;
    snapshot: ((canvas: HTMLCanvasElement) => void) | undefined;
    getCachedLayerBitmap: (
      key: string,
      strokes: Stroke[],
      tint?: string,
      view?: ReturnType<typeof viewportLayer>
    ) => HTMLCanvasElement;
    viewport: DOMMatrix | null;
    worldWidth: number;
    worldHeight: number;
  }
) {
  const { layers, currentFrame, onionSkin, isPlaying, onionPrev, onionNext } = scene;
  const { clipGroupCanvasRef, clipBlendScratchRef } = surfaces;

  type Region = { x: number; y: number; width: number; height: number };
  const paintRange = (stageCtx: CanvasRenderingContext2D, start: number, end: number, region?: Region) => {
    // Live segment region: mask/clip scratch surfaces work only inside it.
    // Band-cache paints pass no region, so cached bands stay complete.
    const r = region && region.width > 0 && region.height > 0 ? region : undefined;
    const renderLayerInto = withLayerMasks(ordered, canvasWidth, canvasHeight, drawRawLayer, r);
    let idx = start;
    while (idx < end) {
      const layer = ordered[idx];
      // Orphan clippingMask at very bottom has no base -> skip (consistent with export!)
      if (layer.clippingMask) {
        idx++;
        continue;
      }
      // Group consecutive clippingMask layers with their base BEFORE visibility skip (hiding base hides its clipped children!)
      let look = idx + 1;
      while (look < end && ordered[look].clippingMask) look++;

      if (!isLayerEffectivelyVisible(layer, layers, soloActive)) {
        idx = look;
        continue;
      }

      if (layer.adjustment) {
        if (!deferPost || !layer.postProcess) applyAdjustment(stageCtx, layer, layers, currentFrame, drawRawLayer, 1, scene.transparentPaper ? null : '#fff', r);
        idx = look;
        continue;
      }
      if (!snapshot && onionSkin && !isPlaying && !layer.holdFrames) {
        // Drawing-aware Onion Skin: step through distinct drawn cels (works cleanly on 2s/3s & celDurations!)
        const { prevSlice, nextSlice } = onionFrames(layer, currentFrame, onionPrev, onionNext);
        for (let i = 0; i < prevSlice.length; i++) {
          const f = prevSlice[i];
          const stepDist = prevSlice.length - i;
          const prevStrokes = layer.frames[f];
          if (!prevStrokes || prevStrokes.length === 0) continue;
          const okf = getInterpolatedLayerTransform(layer, f);
          const bmp = getCachedLayerBitmap(
            `${layer.id}:${f}:prev`,
            prevStrokes,
            '#e04848',
            viewport ? viewportLayer(viewport, worldWidth, worldHeight, okf) : undefined
          );
          stageCtx.save();
          stageCtx.globalAlpha = 0.45 / stepDist;
          if (viewport) stageCtx.translate(canvasWidth / 2, canvasHeight / 2);
          else {
            stageCtx.translate(canvasWidth / 2 + okf.x, canvasHeight / 2 + okf.y);
            stageCtx.rotate((okf.rotation * Math.PI) / 180);
            stageCtx.scale(okf.scale, okf.scale);
          }
          stageCtx.drawImage(bmp, -canvasWidth / 2, -canvasHeight / 2);
          stageCtx.restore();
        }
        for (let i = 0; i < nextSlice.length; i++) {
          const f = nextSlice[i];
          const stepDist = i + 1;
          const nextStrokes = layer.frames[f];
          if (!nextStrokes || nextStrokes.length === 0) continue;
          const okf = getInterpolatedLayerTransform(layer, f);
          const bmp = getCachedLayerBitmap(
            `${layer.id}:${f}:next`,
            nextStrokes,
            '#32b85c',
            viewport ? viewportLayer(viewport, worldWidth, worldHeight, okf) : undefined
          );
          stageCtx.save();
          stageCtx.globalAlpha = 0.45 / stepDist;
          if (viewport) stageCtx.translate(canvasWidth / 2, canvasHeight / 2);
          else {
            stageCtx.translate(canvasWidth / 2 + okf.x, canvasHeight / 2 + okf.y);
            stageCtx.rotate((okf.rotation * Math.PI) / 180);
            stageCtx.scale(okf.scale, okf.scale);
          }
          stageCtx.drawImage(bmp, -canvasWidth / 2, -canvasHeight / 2);
          stageCtx.restore();
        }
      }

      let childIndex = idx + 1;
      while (childIndex < look && !isLayerEffectivelyVisible(ordered[childIndex], layers, soloActive)) {
        childIndex++;
      }

      if (childIndex < look) {
        if (!clipGroupCanvasRef.current) {
          clipGroupCanvasRef.current = document.createElement('canvas');
        }
        let gCanvas = clipGroupCanvasRef.current;
        if (gCanvas.width !== canvasWidth || gCanvas.height !== canvasHeight) {
          gCanvas.width = canvasWidth;
          gCanvas.height = canvasHeight;
        }
        let gctx = gCanvas.getContext('2d');
        if (gctx) {
          const intoGroup = (ctx: CanvasRenderingContext2D, target: DrawingLayer, op: GlobalCompositeOperation) => {
            if (!r) return renderLayerInto(ctx, target, op);
            ctx.save();
            ctx.beginPath();
            ctx.rect(r.x, r.y, r.width, r.height);
            ctx.clip();
            const result = renderLayerInto(ctx, target, op);
            ctx.restore();
            return result;
          };
          if (r) gctx.clearRect(r.x, r.y, r.width, r.height);
          else gctx.clearRect(0, 0, canvasWidth, canvasHeight);
          intoGroup(gctx, layer, 'source-over');
          const firstVisible = childIndex;
          for (; childIndex < look; childIndex++) {
            const clipChild = ordered[childIndex];
            if (childIndex !== firstVisible && !isLayerEffectivelyVisible(clipChild, layers, soloActive)) continue;
            if (clipChild.adjustment) {
              if (!deferPost || !clipChild.postProcess) applyAdjustment(gctx, clipChild, layers, currentFrame, drawRawLayer, 1, null, r);
              continue;
            }
            const childBlend = clipChild.blendMode || 'source-over';
            if (childBlend === 'source-over') {
              intoGroup(gctx, clipChild, 'source-atop');
            } else {
              // Preserve Multiply/Screen/Overlay blend modes clipped strictly to base alpha (reusing persistent scratch canvas!)
              if (!clipBlendScratchRef.current) {
                clipBlendScratchRef.current = document.createElement('canvas');
              }
              const blendScratch = clipBlendScratchRef.current;
              if (blendScratch.width !== canvasWidth || blendScratch.height !== canvasHeight) {
                blendScratch.width = canvasWidth;
                blendScratch.height = canvasHeight;
              }
              const bctx = blendScratch.getContext('2d');
              if (bctx) {
                if (r) {
                  bctx.globalCompositeOperation = 'source-over';
                  bctx.clearRect(r.x, r.y, r.width, r.height);
                  bctx.drawImage(gCanvas, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height);
                } else {
                  bctx.globalCompositeOperation = 'copy';
                  bctx.drawImage(gCanvas, 0, 0);
                  bctx.globalCompositeOperation = 'source-over';
                }
                intoGroup(bctx, clipChild, childBlend);
                bctx.globalCompositeOperation = 'destination-in';
                if (r) bctx.drawImage(gCanvas, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height);
                else bctx.drawImage(gCanvas, 0, 0);
                bctx.globalCompositeOperation = 'source-over';
                // Continue on the masked result instead of copying it back to the group.
                clipBlendScratchRef.current = gCanvas;
                clipGroupCanvasRef.current = blendScratch;
                gCanvas = blendScratch;
                gctx = bctx;
              } else {
                intoGroup(gctx, clipChild, 'source-atop');
              }
            }
          }
          stageCtx.save();
          stageCtx.globalCompositeOperation = layer.blendMode || 'source-over';
          if (r) stageCtx.drawImage(gCanvas, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height);
          else stageCtx.drawImage(gCanvas, 0, 0);
          stageCtx.restore();
        }
        idx = look;
        continue;
      }

      renderLayerInto(stageCtx, layer, layer.blendMode || 'source-over');
      idx = look;
    }
  };

  return paintRange;
}
