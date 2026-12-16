import type { useStageScene } from './useStageScene';
import type { useStageSurfaces } from './useStageSurfaces';
import type { createLayerPainter } from './createLayerPainter';
import { viewportLayer } from '../canvas/infiniteView';
import { applyAdjustment } from '../../utils/adjustmentStack';
import { indexFrames, lowerBound } from '../../utils/frameIndex';
import { Stroke, type DrawingLayer } from '../../types/harmony';
import {
  getEffectiveCelSourceFrame,
  isLayerEffectivelyVisible,
  getInterpolatedLayerTransform,
  withLayerMasks
} from '../../utils/canvasRenderer';
type Inputs = {
  scene: Pick<
    ReturnType<typeof useStageScene>,
    'layers' | 'currentFrame' | 'onionSkin' | 'isPlaying' | 'onionPrev' | 'onionNext'
  >;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'clipGroupCanvasRef' | 'clipBlendScratchRef'>;
};

export function createBandPainter(
  { scene, surfaces }: Inputs,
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

  const renderLayerInto = withLayerMasks(ordered, canvasWidth, canvasHeight, drawRawLayer);
  const paintRange = (stageCtx: CanvasRenderingContext2D, start: number, end: number) => {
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
        applyAdjustment(stageCtx, layer, layers, currentFrame, drawRawLayer);
        idx = look;
        continue;
      }
      if (!snapshot && onionSkin && !isPlaying && !layer.holdFrames) {
        // Drawing-aware Onion Skin: step through distinct drawn cels (works cleanly on 2s/3s & celDurations!)
        const { drawn } = indexFrames(layer.frames);
        const start = getEffectiveCelSourceFrame(layer, currentFrame) || currentFrame;
        const pos = lowerBound(drawn, start);
        const next = drawn[pos] === start ? pos + 1 : pos;
        const prevSlice = drawn.slice(Math.max(0, pos - onionPrev), pos);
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
        const nextSlice = drawn.slice(next, next + onionNext);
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

      // Collect visible consecutive clippingMask layers directly above this base layer (WYSIWYG with export!)
      const clippedChildren: typeof ordered = [];
      for (let k = idx + 1; k < look; k++) {
        if (isLayerEffectivelyVisible(ordered[k], layers, soloActive)) {
          clippedChildren.push(ordered[k]);
        }
      }

      if (clippedChildren.length > 0 && !layer.clippingMask) {
        if (!clipGroupCanvasRef.current) {
          clipGroupCanvasRef.current = document.createElement('canvas');
        }
        const gCanvas = clipGroupCanvasRef.current;
        if (gCanvas.width !== canvasWidth || gCanvas.height !== canvasHeight) {
          gCanvas.width = canvasWidth;
          gCanvas.height = canvasHeight;
        }
        const gctx = gCanvas.getContext('2d');
        if (gctx) {
          gctx.clearRect(0, 0, canvasWidth, canvasHeight);
          renderLayerInto(gctx, layer, 'source-over');
          for (const clipChild of clippedChildren) {
            if (clipChild.adjustment) {
              applyAdjustment(gctx, clipChild, layers, currentFrame, drawRawLayer);
              continue;
            }
            const childBlend = clipChild.blendMode || 'source-over';
            if (childBlend === 'source-over') {
              renderLayerInto(gctx, clipChild, 'source-atop');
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
                bctx.clearRect(0, 0, canvasWidth, canvasHeight);
                bctx.globalCompositeOperation = 'source-over';
                bctx.drawImage(gCanvas, 0, 0);
                renderLayerInto(bctx, clipChild, childBlend);
                bctx.globalCompositeOperation = 'destination-in';
                bctx.drawImage(gCanvas, 0, 0);
                bctx.globalCompositeOperation = 'source-over';
                gctx.clearRect(0, 0, canvasWidth, canvasHeight);
                gctx.drawImage(blendScratch, 0, 0);
              } else {
                renderLayerInto(gctx, clipChild, 'source-atop');
              }
            }
          }
          stageCtx.save();
          stageCtx.globalCompositeOperation = layer.blendMode || 'source-over';
          stageCtx.drawImage(gCanvas, 0, 0);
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
