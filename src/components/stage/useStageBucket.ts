import { bucketUnion, fillPaths } from './fillSymmetry';
import type { useStageScene } from './useStageScene';
import type { useStageFeedback } from './useStageFeedback';
import type { useStageSelection } from './useStageSelection';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import { useMemo, useRef, useEffect, useState, useCallback } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { type Point } from '../../types/harmony';
import { isLayerEffectivelyVisible } from '../../utils/canvasRenderer';
import { performFloodFill, type BucketRaster } from '../../utils/floodFill';
import { performEncloseAndFill } from '../../utils/smartFill';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'showFillToast'>;
  selection: Pick<ReturnType<typeof useStageSelection>, 'lassoClosed' | 'selectionPolys' | 'lassoInverted'>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'imageTick' | 'viewportTick'>;
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'spaceHeld' | 'rHeld' | 'altHeld'>;
  transformState: Pick<ReturnType<typeof useStageTransform>, 'transformActive'>;
};

export function useStageBucket({ scene, feedback, selection, surfaces, gesture, transformState }: Inputs) {
  const {
    autoFillSilhouetteTrigger,
    captureTimelapseStep,
    layers,
    activeLayerId,
    bucketReference,
    currentFrame,
    canvasWidth,
    canvasHeight,
    activeColor,
    bucketTolerance,
    bucketExpand,
    bucketCloseGap,
    activeTool,
    zoom,
    panX,
    panY,
    rotation,
    flipX,
    cameraViewMode,
    isPlaying,
    isEcoMode,
    cropMode,
    pushRecentColor,
    addStroke,
    activeArtLayer,
    activeSwatch,
    brushOpacity,
    bucketBehind
  } = scene;
  const { showFillToast } = feedback;
  const { lassoClosed, selectionPolys, lassoInverted } = selection;
  const { imageTick, viewportTick } = surfaces;
  const { spaceHeld, rHeld, altHeld } = gesture;
  const { transformActive } = transformState;

  useEffect(() => {
    if (autoFillSilhouetteTrigger === 0) return;
    const state = useHarmonyStore.getState();
    const activeLayer = state.layers.find((l) => l.id === state.activeLayerId);
    if (
      !activeLayer ||
      activeLayer.adjustment ||
      activeLayer.locked ||
      activeLayer.type !== 'drawing' ||
      !isLayerEffectivelyVisible(activeLayer, state.layers)
    ) {
      showFillToast('Selecione uma camada de desenho visível e desbloqueada.', false);
      return;
    }
    const outcome = performEncloseAndFill(
      state.layers,
      state.activeLayerId,
      state.bucketReference,
      state.currentFrame,
      state.canvasWidth,
      state.canvasHeight,
      null,
      state.activeColor,
      state.bucketTolerance,
      state.bucketExpand,
      state.bucketCloseGap,
      state.encloseBridgeLines,
      lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
      lassoInverted,
      state.encloseAutoRescueGap
    );
    if (outcome.fill) {
      const fillRes = outcome.fill;
      const swatch = state.swatches.find((sw) => sw.id === state.activeSwatchId) || state.swatches[0];
      const applied = state.addStroke(
        {
          id: `st-enclose-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tool: 'image',
          artLayer: state.activeArtLayer,
          swatchId: swatch.id,
          color: state.activeColor,
          size: 1,
          opacity: state.bucketOpacity,
          smoothing: 0,
          points: [{ x: fillRes.x, y: fillRes.y }],
          imageDataUrl: fillRes.dataUrl,
          imageX: fillRes.x,
          imageY: fillRes.y,
          imageW: fillRes.w,
          imageH: fillRes.h
        },
        state.bucketBehind
      );
      if (applied === false) return;
      state.pushRecentColor(state.activeColor);
      captureTimelapseStep();
      showFillToast(outcome.message, true, `${fillRes.x},${fillRes.y},${fillRes.w}x${fillRes.h}`);
    } else {
      showFillToast(outcome.message, false);
    }
  }, [autoFillSilhouetteTrigger, showFillToast]);

  const bucketProbe = useHarmonyStore((s) => s.bucketProbe);
  const [hoverSeed, setHoverSeed] = useState<Point | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const [bucketMask, setBucketMask] = useState<ReturnType<typeof performFloodFill>>(null);
  // Color, seed, selection and gap settings affect the mask only. A new source
  // revision drops the previous RGBA buffer, including when leaving the tool.
  const raster = useMemo<BucketRaster | undefined>(
    () => (activeTool === 'paint' || activeTool === 'magicwand') && !isPlaying ? { eco: isEcoMode } : undefined,
    [activeTool, isPlaying, isEcoMode, layers, activeLayerId, bucketReference, currentFrame, canvasWidth, canvasHeight, imageTick]
  );
  const calculateBucket = useCallback(
    (point: Point) => {
      const layer = layers.find((l) => l.id === activeLayerId);
      if (!layer || layer.type !== 'drawing' || layer.locked || !isLayerEffectivelyVisible(layer, layers)) return null;
      return bucketUnion(fillPaths([point], scene), seed => performFloodFill(
        layers,
        activeLayerId,
        bucketReference,
        currentFrame,
        canvasWidth,
        canvasHeight,
        seed.x,
        seed.y,
        activeColor,
        bucketTolerance,
        bucketExpand,
        bucketCloseGap,
        lassoClosed ? selectionPolys : null,
        lassoInverted,
        raster
      ));
    },
    [
      layers,
      activeLayerId,
      currentFrame,
      canvasWidth,
      canvasHeight,
      activeColor,
      bucketReference,
      bucketTolerance,
      bucketExpand,
      bucketCloseGap,
      lassoClosed,
      selectionPolys,
      lassoInverted,
      scene.symmetryMode,
      scene.symmetrySettings,
      imageTick,
      raster
    ]
  );

  const lastBucket = useRef<{
    calculate: typeof calculateBucket;
    x: number;
    y: number;
    mask: ReturnType<typeof performFloodFill>;
  } | null>(null);
  const hoverPixel = useRef<Point | null>(null);
  const clearBucketHover = () => {
    hoverPixel.current = null;
    window.clearTimeout(hoverTimer.current);
    setHoverSeed(null);
  };
  useEffect(() => {
    clearBucketHover();
    useHarmonyStore.getState().setBucketProbe(null);
    return () => window.clearTimeout(hoverTimer.current);
  }, [activeTool, activeLayerId, currentFrame]);
  useEffect(() => {
    clearBucketHover();
  }, [zoom, panX, panY, rotation, flipX, cameraViewMode, isPlaying, viewportTick]);
  const seed = bucketProbe === null ? hoverSeed : bucketProbe === 'pick' ? null : bucketProbe;
  useEffect(() => {
    setBucketMask(null);
    lastBucket.current = null;
    if (activeTool !== 'paint' || !seed || isPlaying || spaceHeld || rHeld || altHeld || transformActive || cropMode)
      return;
    const id = window.setTimeout(() => {
      const mask = calculateBucket(seed);
      lastBucket.current = { calculate: calculateBucket, x: seed.x, y: seed.y, mask };
      setBucketMask(mask);
    }, 35);
    return () => window.clearTimeout(id);
  }, [calculateBucket, seed, activeTool, isPlaying, spaceHeld, rHeld, altHeld, transformActive, cropMode]);

  const applyBucket = (pt: Point) => {
    clearBucketHover();
    setBucketMask(null);
    const cached = lastBucket.current;
    const fillRes =
      cached?.calculate === calculateBucket && cached.x === pt.x && cached.y === pt.y
        ? cached.mask
        : calculateBucket(pt);
    if (fillRes) {
      const applied = addStroke(
        {
          id: `st-bucket-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tool: 'image',
          artLayer: activeArtLayer,
          swatchId: activeSwatch.id,
          color: activeColor,
          size: 1,
          opacity: brushOpacity,
          smoothing: 0,
          points: [{ x: fillRes.x, y: fillRes.y }],
          imageDataUrl: fillRes.canvas.toDataURL('image/png'),
          imageX: fillRes.x,
          imageY: fillRes.y,
          imageW: fillRes.w,
          imageH: fillRes.h
        },
        bucketBehind
      );
      if (applied === false) return;
      pushRecentColor(activeColor);
      captureTimelapseStep();
    }
  };
  useEffect(() => {
    if (activeTool !== 'paint' || !bucketProbe || bucketProbe === 'pick' || isPlaying) return;
    const apply = () => {
      applyBucket(bucketProbe);
      useHarmonyStore.getState().setBucketProbe('pick');
    };
    window.addEventListener('celsketch:apply-bucket-preview', apply);
    return () => window.removeEventListener('celsketch:apply-bucket-preview', apply);
  });

  return { wandRaster: activeTool === 'magicwand' ? raster : undefined, bucketMask, bucketProbe, applyBucket, hoverPixel, clearBucketHover, hoverTimer, setHoverSeed };
}
