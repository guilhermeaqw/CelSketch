import { expandPickedPath, requestLayerReveal } from '../layerReveal';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { artworkLayers } from '../../store/layerPresentation';
import { strokesAtProbe } from '../canvas/pickCoverage';
import type { useStageScene } from './useStageScene';
import type { useStageRulers } from './useStageRulers';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageFeedback } from './useStageFeedback';
import { useOutputCurve } from '../../store/pressureCurves';
import { response } from '../../utils/responseCurve';
import { resolvePressure, type PressureInput } from '../canvas/penPressure';
import { useCallback } from 'react';
import { type Point } from '../../types/harmony';
import {
  renderStroke,
  getEffectiveCelSourceFrame,
  getEffectiveFrameStrokes,
  isLayerEffectivelyVisible,
  getInterpolatedLayerTransform,
  renderFrameToCanvas
} from '../../utils/canvasRenderer';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  ruler: Pick<ReturnType<typeof useStageRulers>, 'screenToCanvas'>;
  surfaces: Pick<
    ReturnType<typeof useStageSurfaces>,
    | 'canvasRef'
    | 'eyedropperCanvasRef'
    | 'imageTick'
    | 'eyedropperKeyRef'
    | 'eyedropperLayersRef'
    | 'layerBitmapCacheRef'
    | 'containerRef'
  >;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'setPickedLayerToast' | 'pickedToastTimerRef'>;
};

// One pair per mounted stage. No layer references or sampled pixel data survive
// a pick in JS. A new batch clears the strip, including any early-hit residue.
const probes = new WeakMap<object, {local: HTMLCanvasElement; batch: HTMLCanvasElement}>();
function pickSurfaces(owner:object) {
  let pair=probes.get(owner);
  if (!pair) {
    const local=document.createElement('canvas'), batch=document.createElement('canvas');
    local.width=local.height=7;
    batch.width=128;
    batch.height=7*32;
    pair={local,batch};
    probes.set(owner,pair);
  }
  return pair;
}

export function useStageSampling({ scene, ruler, surfaces, feedback }: Inputs) {
  const {
    activeBrushPreset,
    eraserPreset,
    usePressure,
    activeTool,
    infiniteCanvas,
    canvasWidth,
    canvasHeight,
    currentFrame,
    layers: documentLayers,
    setActiveColor,
    pushRecentColor,
    setActiveLayer
  } = scene;
  const layers = artworkLayers(documentLayers);
  const { screenToCanvas } = ruler;
  const {
    canvasRef,
    eyedropperCanvasRef,
    imageTick,
    eyedropperKeyRef,
    eyedropperLayersRef,
    layerBitmapCacheRef,
    containerRef
  } = surfaces;
  const { setPickedLayerToast, pickedToastTimerRef } = feedback;

  const { curve: brushCurve } = useOutputCurve(activeBrushPreset);
  const { curve: eraserCurve } = useOutputCurve(eraserPreset, true);
  const brushAlpha = useOutputCurve(activeBrushPreset, false, true);
  const eraserAlpha = useOutputCurve(eraserPreset, true, true);
  const getPointFromEvent = useCallback(
    (ev: { clientX: number; clientY: number } & PressureInput): Point => {
      const base = screenToCanvas(ev.clientX, ev.clientY);
      const raw = resolvePressure(ev, usePressure);
      const erase = activeTool === 'eraser' || (ev.pointerType === 'pen' && ((ev as PointerEvent).buttons & 32) !== 0);
      const curve = erase ? eraserCurve : activeTool === 'brush' || activeTool === 'pencil' ? brushCurve : null;
      const separate = erase ? eraserAlpha.enabled : brushAlpha.enabled;
      const pressure = curve && !separate ? Math.max(0.02, response(raw, curve)) : raw;
      return { x: base.x, y: base.y, pressure };
    },
    [screenToCanvas, usePressure, activeTool, brushCurve, eraserCurve, brushAlpha.enabled, eraserAlpha.enabled]
  );

  const readColorAtClient = useCallback(
    (clientX: number, clientY: number): string | null => {
      if (infiniteCanvas) {
        let color: string | null = null;
        window.dispatchEvent(
          new CustomEvent('celsketch:export-view', {
            detail: (surface: HTMLCanvasElement) => {
              const rect = canvasRef.current?.getBoundingClientRect();
              if (!rect) return;
              const x = Math.floor(((clientX - rect.left) * surface.width) / rect.width);
              const y = Math.floor(((clientY - rect.top) * surface.height) / rect.height);
              if (x < 0 || y < 0 || x >= surface.width || y >= surface.height) return;
              const rgba = surface.getContext('2d')?.getImageData(x, y, 1, 1).data;
              if (rgba) color = '#' + Array.from(rgba.slice(0, 3), (n) => n.toString(16).padStart(2, '0')).join('');
            }
          })
        );
        return color;
      }
      const pt = screenToCanvas(clientX, clientY);
      const px = Math.floor(pt.x);
      const py = Math.floor(pt.y);
      if (px < 0 || py < 0 || px >= canvasWidth || py >= canvasHeight) return null;

      // Render clean artwork (no Grid, Onion Skin, Marching Ants, or Guides) into a cached offscreen canvas!
      if (!eyedropperCanvasRef.current) {
        eyedropperCanvasRef.current = document.createElement('canvas');
      }
      const key = `${currentFrame}:${canvasWidth}x${canvasHeight}:${imageTick}`;
      if (eyedropperKeyRef.current !== key || eyedropperLayersRef.current !== layers) {
        renderFrameToCanvas(
          eyedropperCanvasRef.current,
          layers,
          currentFrame,
          canvasWidth,
          canvasHeight,
          '#ffffff',
          false
        );
        eyedropperKeyRef.current = key;
        eyedropperLayersRef.current = layers;
      }
      const ectx = eyedropperCanvasRef.current.getContext('2d', { willReadFrequently: true });
      if (!ectx) return null;
      const data = ectx.getImageData(px, py, 1, 1).data;
      const toHex = (n: number) => n.toString(16).padStart(2, '0');
      return `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`;
    },
    [infiniteCanvas, screenToCanvas, layers, currentFrame, canvasWidth, canvasHeight, imageTick]
  );

  const sampleColorAtClient = useCallback(
    (clientX: number, clientY: number) => {
      const hex = readColorAtClient(clientX, clientY);
      if (hex) {
        setActiveColor(hex);
        pushRecentColor(hex);
      }
    },
    [readColorAtClient, setActiveColor, pushRecentColor]
  );

  const pickLayerAtCanvasPoint = useCallback(
    (pt: Point, clientX: number, clientY: number) => {
      const { local:probe, batch } = pickSurfaces(layerBitmapCacheRef);
      const pctx = probe.getContext('2d', { willReadFrequently: true });
      if (!pctx) return;

      // Stack up to 32 cached 7x7 samples in paint order. Keep the surface
      // GPU-eligible and read only the narrow occupied strip once per batch.
      // Uncached strokes keep their own local 7x7 coordinates and eraser state.
      const capacity = 32;
      const gpu = batch.getContext('2d', { willReadFrequently: false });
      let needsClear=true;
      const pending: typeof layers = [];
      function select(layer: typeof layers[number]) {
        const state = useHarmonyStore.getState();
        const current = state.layers;
        const expanded = expandPickedPath(current, layer.id);
        if (expanded !== current) {
          useHarmonyStore.setState({ layers: expanded, activeLayerId:layer.id, selectedLayerIds:[layer.id] });
        } else if (state.activeLayerId !== layer.id || state.selectedLayerIds?.length !== 1 ||
                   state.selectedLayerIds[0] !== layer.id) setActiveLayer(layer.id);
        requestLayerReveal(layer.id);
        const rect = containerRef.current?.getBoundingClientRect();
        const relX = rect ? clientX - rect.left : clientX;
        const relY = rect ? clientY - rect.top : clientY;
        setPickedLayerToast({ name: layer.name, x: relX, y: relY });
        if (pickedToastTimerRef.current) window.clearTimeout(pickedToastTimerRef.current);
        pickedToastTimerRef.current = window.setTimeout(() => setPickedLayerToast(null), 1100);
      }
      function flush() {
        if (!pending.length || !gpu) return false;
        const bytes = gpu.getImageData(0, 0, 7, pending.length * 7).data;
        if (gpu.isContextLost?.()) return true; // never select through a lost sample
        for (let i = 3; i < bytes.length; i += 4) {
          if (bytes[i] > 15) {
            select(pending[Math.floor(i / (7 * 7 * 4))]);
            return true;
          }
        }
        gpu.clearRect(0, 0, 7, pending.length * 7);
        pending.length = 0;
        return false;
      }
      const hasSolo = layers.some((l) => l.solo && l.type !== 'folder');
      // The common case needs one translation, not a canvas state round trip
      // per layer. Keep the exact Canvas matrix for animated transforms.
      pctx.save();
      pctx.translate(3-pt.x,3-pt.y);
      const plain=pctx.getTransform();
      pctx.restore();
      for (const layer of layers) {
        if (!isLayerEffectivelyVisible(layer, layers, hasSolo)) continue;
        const strokes = getEffectiveFrameStrokes(layer, currentFrame);
        if (strokes.length === 0) continue;

        // A layer pick only needs the pixels under the pointer. Reuse the
        // original cel, never a viewport crop, tinted onion skin or stale frame.
        const frame = getEffectiveCelSourceFrame(layer, currentFrame);
        const cached = !infiniteCanvas && layerBitmapCacheRef.current.get(layer.id + ':' + frame + ':base');
        const animated = layer.keyframes && Object.keys(layer.keyframes).length;
        const nearbyPlain = !animated && !cached ? strokesAtProbe(strokes,plain) : undefined;
        if (nearbyPlain && !nearbyPlain.length) continue;
        pctx.clearRect(0,0,7,7);
        pctx.save();
        pctx.translate(3-pt.x,3-pt.y);
        if (animated) {
          const kf = getInterpolatedLayerTransform(layer,currentFrame);
          pctx.translate(canvasWidth/2+kf.x,canvasHeight/2+kf.y);
          pctx.rotate((kf.rotation*Math.PI)/180);
          pctx.scale(kf.scale,kf.scale);
          pctx.translate(-canvasWidth/2,-canvasHeight/2);
        }
        if (
          cached &&
          cached.strokesRef === strokes &&
          cached.imgTick === imageTick &&
          cached.width === canvasWidth &&
          cached.height === canvasHeight &&
          !cached.canvas.getContext('2d')?.isContextLost?.()
        ) {
          if (gpu) {
            if (needsClear) { gpu.clearRect(0,0,7,batch.height); needsClear=false; }
            const y = pending.length * 7;
            gpu.save();
            gpu.beginPath();
            gpu.rect(0, y, 7, 7);
            gpu.clip();
            gpu.translate(0, y);
            const m = pctx.getTransform();
            gpu.transform(m.a, m.b, m.c, m.d, m.e, m.f);
            gpu.drawImage(cached.canvas, 0, 0);
            gpu.restore();
            pctx.restore();
            pending.push(layer);
            if (pending.length === capacity && flush()) return;
            continue;
          }
          pctx.drawImage(cached.canvas, 0, 0);
        } else {
          const nearby = nearbyPlain ?? strokesAtProbe(strokes, pctx.getTransform());
          if (!nearby.length) {
            pctx.restore();
            continue;
          }
          for (const stroke of nearby) renderStroke(pctx, stroke);
        }
        pctx.restore();

        const data = pctx.getImageData(0, 0, 7, 7).data;
        let hit = false;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] > 15) {
            hit = true;
            break;
          }
        }
        if (hit) {
          // Earlier cached layers win. An empty local probe needs no GPU readback.
          if (flush()) return;
          select(layer);
          return;
        }
      }
      flush();
    },
    [layers, currentFrame, canvasWidth, canvasHeight, setActiveLayer, infiniteCanvas, imageTick]
  );

  return {
    getPointFromEvent,
    pickLayerAtCanvasPoint,
    sampleColorAtClient,
    eraserAlpha,
    brushAlpha,
    eraserCurve,
    brushCurve,
    readColorAtClient
  };
}
