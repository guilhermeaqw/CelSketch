import type { useStageScene } from './useStageScene';
import type { usePaintGuard } from './usePaintGuard';
import type { useStageBucket } from './useStageBucket';
import type { useStageFeedback } from './useStageFeedback';
import type { useStageSelection } from './useStageSelection';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSampling } from './useStageSampling';
import type { useStageRulers } from './useStageRulers';
import { linear } from '../../utils/responseCurve';
import React from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { type Point, type Stroke } from '../../types/harmony';
import { getEffectiveFrameStrokes, isLayerEffectivelyVisible } from '../../utils/canvasRenderer';
import { performOutsideClickSilhouetteFill } from '../../utils/smartFill';
import { getCachedImage } from '../../utils/layerResolver';
import { isDabPreset } from '../../utils/dabEligibility';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  blocking: Pick<ReturnType<typeof usePaintGuard>, 'paintBlock' | 'setBlockedHint'>;
  bucket: Pick<ReturnType<typeof useStageBucket>, 'bucketProbe' | 'applyBucket'>;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'showFillToast'>;
  selection: Pick<ReturnType<typeof useStageSelection>, 'lassoClosed' | 'selectionPolys' | 'lassoInverted'>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'layerBitmapCacheRef' | 'scheduleLivePaint' | 'containerRef'>;
  gesture: ReturnType<typeof useStrokeSession>;
  input: Pick<ReturnType<typeof useStageSampling>, 'eraserAlpha' | 'brushAlpha' | 'eraserCurve' | 'brushCurve'>;
  ruler: Pick<
    ReturnType<typeof useStageRulers>,
    'mixerStamp' | 'ellipseRuler' | 'connecting' | 'lastLinePoint' | 'linePreview'
  >;
};

export function createPaintPress({
  scene,
  blocking,
  bucket,
  feedback,
  selection,
  surfaces,
  gesture,
  input,
  ruler
}: Inputs) {
  const {
    layers,
    activeLayerId,
    activeTool,
    currentFrame,
    encloseMode,
    bucketReference,
    canvasWidth,
    canvasHeight,
    activeColor,
    bucketCloseGap,
    pushRecentColor,
    addStroke,
    activeArtLayer,
    activeSwatch,
    brushOpacity,
    bucketBehind,
    captureTimelapseStep,
    eraserPreset,
    activeBrushPreset,
    usePressure,
    secondaryColor,
    gradientMode,
    gradientToTransparent,
    eraserSize,
    brushSize,
    eraserMinSize,
    brushMinSize,
    eraserOpacity,
    brushSmoothing,
    shapeFilled,
    polygonSides
  } = scene;
  const { paintBlock, setBlockedHint } = blocking;
  const { bucketProbe, applyBucket } = bucket;
  const { showFillToast } = feedback;
  const { lassoClosed, selectionPolys, lassoInverted } = selection;
  const { layerBitmapCacheRef, scheduleLivePaint, containerRef } = surfaces;
  const {
    enclosePointsRef,
    encloseActiveRef,
    setIsDrawing,
    setTextDraft,
    shiftLineAxisRef,
    shiftLineOriginRef,
    timedStart,
    draftStrokeRef,
    stabilizerCursorRef,
    stabilizerTipRef
  } = gesture;
  const { eraserAlpha, brushAlpha, eraserCurve, brushCurve } = input;
  const { mixerStamp, ellipseRuler, connecting, lastLinePoint, linePreview } = ruler;
  return (e: React.PointerEvent<HTMLCanvasElement>, pt: Point) => {
    // Block drawing/painting/text on locked, effectively hidden (folder/solo), camera, or folder layers right on pointer-down!
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (!activeLayer || paintBlock) {
      setBlockedHint(true);
      return;
    }

    // Support stylus eraser end (bitmask 32, works when buttons === 32 or 33) automatically
    const isStylusEraser = e.pointerType === 'pen' && (e.buttons & 32) !== 0;
    const effectiveTool = isStylusEraser ? 'eraser' : activeTool;

    // Real Scanline Flood-Fill Paint Bucket with Close Gap & Active Selection clip (G)
    if (effectiveTool === 'paint') {
      if (bucketProbe !== null) {
        useHarmonyStore.getState().setBucketProbe({ x: pt.x, y: pt.y });
      } else {
        applyBucket(pt);
      }
      return;
    }

    // Smart Fill (Preenchimento Inteligente — Shift+F):
    //  - 'silhouette': 1 click OUTSIDE fills the entire character silhouette (or click INSIDE fills that part!)
    //  - 'lasso': loose loop fills all enclosed areas inside
    //  - 'brush': swipe across multiple closed areas without leaking to background
    if (effectiveTool === 'enclosefill') {
      if (!isLayerEffectivelyVisible(activeLayer, layers)) {
        showFillToast('Esta camada está oculta (ou outra camada está em Solo "S").', false);
        return;
      }
      if (activeLayer.alphaLock && getEffectiveFrameStrokes(activeLayer, currentFrame).length === 0) {
        showFillToast('Camada vazia com Alpha Lock ativo — desative o cadeado de transparência.', false);
        return;
      }
      if (activeLayer.clippingMask) {
        const idx = layers.findIndex((l) => l.id === activeLayer.id);
        let baseIdx = idx + 1;
        while (baseIdx < layers.length && layers[baseIdx].clippingMask) baseIdx++;
        const baseLayer = layers[baseIdx];
        if (!baseLayer || getEffectiveFrameStrokes(baseLayer, currentFrame).length === 0) {
          showFillToast(
            'A base do recorte está vazia. Pinte a camada de baixo ou desative o recorte (Ctrl+Alt+G).',
            false
          );
          return;
        }
      }
      if (encloseMode === 'silhouette') {
        const outcome = performOutsideClickSilhouetteFill(
          layers,
          activeLayerId,
          bucketReference,
          currentFrame,
          canvasWidth,
          canvasHeight,
          pt.x,
          pt.y,
          activeColor,
          bucketCloseGap,
          lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
          lassoInverted
        );
        if (outcome.fill) {
          const fillRes = outcome.fill;
          const applied = addStroke(
            {
              id: `st-enclose-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              tool: 'image',
              artLayer: activeArtLayer,
              swatchId: activeSwatch.id,
              color: activeColor,
              size: 1,
              opacity: brushOpacity,
              smoothing: 0,
              points: [{ x: fillRes.x, y: fillRes.y }],
              imageDataUrl: fillRes.dataUrl,
              imageX: fillRes.x,
              imageY: fillRes.y,
              imageW: fillRes.w,
              imageH: fillRes.h
            },
            bucketBehind
          );
          if (applied === false) return;
          // Pre-warm image cache & invalidate active layer bitmap cache so re-fills after deleting/clearing ALWAYS render immediately!
          getCachedImage(fillRes.dataUrl);
          for (const key of Array.from(layerBitmapCacheRef.current.keys())) {
            if (key.startsWith(`${activeLayerId}:`)) {
              layerBitmapCacheRef.current.delete(key);
            }
          }
          pushRecentColor(activeColor);
          captureTimelapseStep();
          showFillToast(outcome.message, true, `${fillRes.x},${fillRes.y},${fillRes.w}x${fillRes.h}`);
        } else {
          showFillToast(outcome.message, false);
        }
        return;
      }
      enclosePointsRef.current = [pt];
      encloseActiveRef.current = true;
      setIsDrawing(true);
      scheduleLivePaint();
      return;
    }

    // Text Tool (T): click anywhere on canvas to place a styled live text editor with PC fonts!
    if (effectiveTool === 'text') {
      const rect = containerRef.current?.getBoundingClientRect();
      const sx = rect ? e.clientX - rect.left : e.clientX;
      const sy = rect ? e.clientY - rect.top : e.clientY;
      setTextDraft({ canvasX: pt.x, canvasY: pt.y, screenX: sx, screenY: sy, value: '' });
      return;
    }

    if (
      effectiveTool === 'brush' ||
      effectiveTool === 'pencil' ||
      effectiveTool === 'eraser' ||
      effectiveTool === 'line' ||
      effectiveTool === 'rectangle' ||
      effectiveTool === 'ellipse' ||
      effectiveTool === 'polygon' ||
      effectiveTool === 'star' ||
      effectiveTool === 'arrow' ||
      effectiveTool === 'gradient'
    ) {
      const isEr = effectiveTool === 'eraser';
      const hasSelClip = lassoClosed && selectionPolys.length > 0;
      shiftLineAxisRef.current = null;
      shiftLineOriginRef.current = pt;
      const newStroke: Stroke = {
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: effectiveTool,
        preset: isEr ? eraserPreset : activeBrushPreset,
        dabErase: isEr && isDabPreset(eraserPreset) ? true : undefined,
        smoothEdges: true,
        pressureMapping:
          (usePressure || (isEr ? eraserAlpha : brushAlpha).programs) &&
          (isEr || effectiveTool === 'brush' || effectiveTool === 'pencil') &&
          (isEr ? eraserAlpha : brushAlpha).enabled
            ? {
                ...(isEr ? eraserAlpha : brushAlpha).programs,
                seed: (isEr ? eraserAlpha : brushAlpha).programs ? Math.floor(Math.random() * 2147483647) : undefined,
                size: isEr ? eraserCurve : brushCurve,
                opacity: (isEr ? eraserAlpha : brushAlpha).curve
              }
            : undefined,
        artLayer: activeArtLayer,
        swatchId: activeSwatch.id,
        color: activeColor,
        secondaryColor: effectiveTool === 'gradient' ? secondaryColor : undefined,
        gradientMode: effectiveTool === 'gradient' ? gradientMode : undefined,
        gradientToTransparent: effectiveTool === 'gradient' ? gradientToTransparent : undefined,
        size: isEr ? eraserSize : brushSize,
        // When Pen Pressure is OFF, force minSizeRatio = 1 (100% uniform single-size stroke!)
        minSizeRatio:
          usePressure || (isEr ? eraserAlpha : brushAlpha).programs?.sizeCode
            ? (isEr ? eraserMinSize : brushMinSize) / 100
            : 1,
        opacity: isEr ? eraserOpacity : brushOpacity,
        smoothing: brushSmoothing,
        points: effectiveTool === 'gradient' ? [pt, pt] : [pt],
        clipPolys: hasSelClip ? selectionPolys.map((poly) => poly.map((p) => ({ x: p.x, y: p.y }))) : undefined,
        clipInverted: hasSelClip && lassoInverted ? true : undefined,
        filled: shapeFilled,
        polygonSides: effectiveTool === 'polygon' || effectiveTool === 'star' ? polygonSides : undefined
      };
      if (effectiveTool === 'brush' && mixerStamp) {
        newStroke.pressureMapping = {
          stamp: mixerStamp,
          size: usePressure ? brushCurve : linear,
          opacity: linear,
          originalInk: true
        };
      }
      const mapping = newStroke.pressureMapping;
      timedStart.current =
        mapping?.stamp ||
        mapping?.shapeCode?.some((n) => n.kind === 'time') ||
        mapping?.sizeCode?.some((n) => n.kind === 'time') ||
        mapping?.inkCode?.some((n) => n.kind === 'time')
          ? e.timeStamp
          : null;
      if (timedStart.current !== null) pt.elapsedMs = 0;
      if (e.shiftKey) ellipseRuler.append.current = null;
      else ellipseRuler.begin(newStroke);
      connecting.current =
        e.shiftKey && !e.ctrlKey && !e.altKey && ['brush', 'pencil', 'eraser'].includes(effectiveTool)
          ? lastLinePoint()
          : null;
      linePreview.current = null;
      if (connecting.current) {
        newStroke.points = [{ ...connecting.current, elapsedMs: 0 }, pt];
        newStroke.smoothing = 0;
      }
      draftStrokeRef.current = newStroke;
      stabilizerCursorRef.current = null;
      stabilizerTipRef.current = pt;
      setIsDrawing(true);
      scheduleLivePaint();
    }
  };
}
