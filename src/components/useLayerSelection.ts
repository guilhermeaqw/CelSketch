import { artworkLayers } from '../store/layerPresentation';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { layerBlock } from '../store/layerMove';
import { frameSlices } from '../utils/frameRenderer';
import type { DrawingLayer, Point } from '../types/harmony';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { renderStroke } from '../utils/canvasRenderer';
import { exportImages, getEffectiveFrameStrokes, getInterpolatedLayerTransform } from '../utils/layerResolver';
import { traceSelectionPath } from '../utils/selectionUtils';
import { maskContours, resizeMask } from '../utils/layerSelectionMask';

interface SelectionTarget {
  setSelectionPolys: (p: Point[][]) => void;
  setLassoPoints: (p: Point[]) => void;
  setLassoCursor: (p: Point | null) => void;
  setLassoClosed: (v: boolean) => void;
  setLassoInverted: (v: boolean) => void;
  setSelectedStrokeIds: (ids: string[]) => void;
}

const listeners = new Set<() => void>();
let receive: ((polys: Point[][]) => void) | undefined;
let request = 0;

// The stage owns the lasso. Its existing effect mirrors changes into the store.
export function useLayerSelectionTarget(target: SelectionTarget, blocked = false) {
  const {setSelectionPolys,setLassoPoints,setLassoCursor,setLassoClosed,setLassoInverted,setSelectedStrokeIds} = target;
  useLayoutEffect(() => {
    if (blocked) return;
    receive = polys => {
      setSelectionPolys(polys);
      setLassoPoints([]);
      setLassoCursor(null);
      setLassoClosed(polys.length > 0);
      setLassoInverted(false);
      setSelectedStrokeIds([]);
    };
    listeners.forEach(fn => fn());
    return () => {
      request++;
      receive = undefined;
      listeners.forEach(fn => fn());
    };
  }, [blocked,setSelectionPolys,setLassoPoints,setLassoCursor,setLassoClosed,setLassoInverted,setSelectedStrokeIds]);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useLayerSelectionReady() {
  return useSyncExternalStore(subscribe, () => !!receive);
}

// Keep document order and ancestor opacity even when the folder is collapsed.
// External mask sources supply alpha only, never their own visible artwork.
function folderStack(layers: DrawingLayer[], id: string) {
  const { moving } = layerBlock(layers, [id]);
  const masks = new Set<string>();
  const solo = layers.some(l => l.solo && l.type !== 'folder');
  const stack: DrawingLayer[] = [];
  for (const l of layers) {
    if (l.type === 'folder') stack.push(l);
    else if (moving.has(l.id) && l.type === 'drawing') {
      if (l.maskLayerId) masks.add(l.maskLayerId);
      stack.push(solo && !l.solo ? { ...l, visible:false } : l);
    }
  }
  for (const l of layers) {
    if (!moving.has(l.id) && masks.has(l.id) && l.type === 'drawing') {
      stack.push({ ...l, visible:false, clippingMask:false });
    }
  }
  return stack;
}

export async function selectPixels(action: {layerId: string} | {expand: boolean; pixels?: number}) {
  const id = ++request;
  const s = useHarmonyStore.getState();
  if (!receive || s.isPlaying || s.cropMode) return;
  const {canvasWidth:w, canvasHeight:h, currentFrame:frame} = s;
  const canvas = document.createElement('canvas');
  try {
    if (w*h > 33554432) throw new Error('Documento grande demais para selecionar pixels.');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    if (!ctx) throw new Error('Não foi possível calcular a seleção.');
    if ('layerId' in action) {
      const layer = s.layers.find(l => l.id === action.layerId);
      if (!layer || (layer.type !== 'drawing' && layer.type !== 'folder') || layer.adjustment) return;
      const group = layer.type === 'folder' ? folderStack(s.layers,layer.id) : undefined;
      const images = exportImages();
      const current = () => {
        const now = useHarmonyStore.getState();
        return id === request && now.activeSceneId === s.activeSceneId && now.currentFrame === frame &&
          artworkLayers(now.layers) === artworkLayers(s.layers) && now.activeSelectionPolys === s.activeSelectionPolys &&
          now.activeSelectionInverted === s.activeSelectionInverted && !now.isPlaying && !now.cropMode &&
          now.canvasWidth === w && now.canvasHeight === h;
      };
      try {
        if (group) {
          await images.prepareFrame(group,frame,true);
          if (!current()) return;
          for (const _ of frameSlices(canvas,group,frame,w,h,null,false,null,undefined,undefined,true)) {
            await new Promise<void>(resolve => setTimeout(resolve,0));
            if (!current()) return;
          }
        } else {
          const strokes = getEffectiveFrameStrokes(layer, frame);
          await images.preload([{...layer, frames:{[frame]:strokes}}], frame, frame);
          if (!current()) return;
          const k = getInterpolatedLayerTransform(layer, frame);
          ctx.translate(w/2+k.x,h/2+k.y);
          ctx.rotate(k.rotation*Math.PI/180);
          ctx.scale(k.scale,k.scale);
          ctx.translate(-w/2,-h/2);
          for (const stroke of strokes) renderStroke(ctx,stroke);
        }
      } finally { images.release(); }
    } else {
      if (!s.activeSelectionPolys?.length) return;
      traceSelectionPath(ctx,s.activeSelectionPolys,s.activeSelectionInverted,w,h);
      ctx.fill('evenodd');
    }
    const mask = new Uint8Array(w*h);
    const threshold = 'expand' in action ? 128 : 1;
    for (let y=0; y<h; y+=256) {
      const pixels = ctx.getImageData(0,y,w,Math.min(256,h-y)).data;
      for (let i=3, dst=y*w; i<pixels.length; i+=4) mask[dst++] = Number(pixels[i] >= threshold);
    }
    const result = 'expand' in action ? resizeMask(mask,w,h,action.expand,action.pixels) : mask;
    receive(maskContours(result,w,h));
  } catch (error) {
    if (id === request) window.alert(error instanceof Error ? error.message : 'Falha ao selecionar pixels.');
  } finally {
    canvas.width = canvas.height = 0;
  }
}
