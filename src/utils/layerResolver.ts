import type { DrawingLayer, LayerTransformKeyframe, Stroke } from '../types/harmony';

export function getInterpolatedLayerTransform(
  layer: DrawingLayer,
  frame: number
): LayerTransformKeyframe {
  const base: LayerTransformKeyframe = {
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    opacity: layer.opacity
  };
  if (!layer.keyframes) return base;
  const keys = Object.keys(layer.keyframes)
    .map(Number)
    .sort((a, b) => a - b);
  if (keys.length === 0) return base;
  if (layer.keyframes[frame]) return layer.keyframes[frame];
  if (frame <= keys[0]) return layer.keyframes[keys[0]];
  if (frame >= keys[keys.length - 1]) return layer.keyframes[keys[keys.length - 1]];

  // Smooth ease-in-out interpolation between surrounding keyframes
  let prevF = keys[0];
  let nextF = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (keys[i] <= frame && keys[i + 1] >= frame) {
      prevF = keys[i];
      nextF = keys[i + 1];
      break;
    }
  }
  const tRaw = (frame - prevF) / Math.max(1, nextF - prevF);
  const t = tRaw * tRaw * (3 - 2 * tRaw); // smoothstep ease
  const a = layer.keyframes[prevF];
  const b = layer.keyframes[nextF];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    scale: a.scale + (b.scale - a.scale) * t,
    rotation: a.rotation + (b.rotation - a.rotation) * t,
    opacity: a.opacity + (b.opacity - a.opacity) * t
  };
}

// Keep an export's decoded images alive independently of the interactive LRU.
const exportsInProgress=new Set<Map<string,HTMLImageElement>>();
export function exportImages(){
  const held=new Map<string,HTMLImageElement>();
  exportsInProgress.add(held);
  return {
    preload:(layers:DrawingLayer[],start:number,end:number)=>preloadFrameImages(layers,start,end,held),
    release(){exportsInProgress.delete(held);held.clear()}
  };
}

const MAX_IMAGE_CACHE = 480;
const imageCache = new Map<string, HTMLImageElement>();

export function getCachedImage(dataUrl: string): HTMLImageElement {
  for(const held of exportsInProgress){
    const cached=held.get(dataUrl);
    if(cached)return cached;
  }
  let img = imageCache.get(dataUrl);
  if (img) {
    // Refresh LRU order
    imageCache.delete(dataUrl);
    imageCache.set(dataUrl, img);
    return img;
  }
  img = new Image();
  img.onload = () => {
    window.dispatchEvent(new Event('celsketch:image-loaded'));
  };
  img.src = dataUrl;
  imageCache.set(dataUrl, img);
  while (imageCache.size > MAX_IMAGE_CACHE) {
    const oldestKey = imageCache.keys().next().value;
    if (!oldestKey) break;
    imageCache.delete(oldestKey);
  }
  return img;
}

/**
 * Preload and decode all image strokes in the requested frame range directly into imageCache
 * so exports, thumbnails, and previews never skip Paint Bucket fills or imported images.
 */
export async function preloadFrameImages(
  layers: DrawingLayer[],
  startFrame?: number,
  endFrame?: number, held?:Map<string,HTMLImageElement>
): Promise<void> {
  const urls = new Set<string>();
  for (const layer of layers) {
    if (layer.type === 'folder') continue;
    for (const [fKey, strokes] of Object.entries(layer.frames || {})) {
      const f = Number(fKey);
      // Include earlier frames too in case of holdFrames / celDurations carrying into startFrame..endFrame
      if (endFrame !== undefined && f > endFrame) continue;
      if (startFrame !== undefined && f < startFrame && !layer.holdFrames && !(layer.celDurations && (layer.celDurations[f] || 1) > 1)) {
        continue;
      }
      for (const st of strokes || []) {
        const stamp=st.pressureMapping?.stamp;
        stamp?.frames.forEach(url=>urls.add(url));
        stamp?.overlays?.forEach(layer=>layer.frames.forEach(url=>urls.add(url)));
        if (st.tool === 'image' && st.imageDataUrl) {
          urls.add(st.imageDataUrl);
        }
      }
    }
  }
  if (urls.size === 0) return;
  await Promise.all(
    Array.from(urls).map(
      (url) =>
        new Promise<void>((resolve) => {
          const img = getCachedImage(url);
          held?.set(url,img);
          if (img.complete && img.naturalWidth > 0) {
            resolve();
            return;
          }
          const finish = () => {
            img.removeEventListener('load', finish);
            img.removeEventListener('error', finish);
            resolve();
          };
          img.addEventListener('load', finish, { once: true });
          img.addEventListener('error', finish, { once: true });
        })
    )
  );
}

function* ancestors(layer: DrawingLayer, allLayers: DrawingLayer[]) {
  if (!layer.parentId) return;
  // Imported projects can contain cycles. Apply each ancestor only once.
  const seen = new Set([layer.id]);
  let parentId: string | null | undefined = layer.parentId;
  while (parentId && !seen.has(parentId)) {
    const parent = allLayers.find(candidate => candidate.id === parentId);
    if (!parent) return;
    seen.add(parent.id);
    yield parent;
    parentId = parent.parentId;
  }
}

export function isLayerEffectivelyVisible(layer: DrawingLayer, allLayers: DrawingLayer[]): boolean {
  if (layer.type === 'folder') return false;
  if (!layer.visible) return false;
  for (const parent of ancestors(layer, allLayers)) {
    if (!parent.visible) return false;
  }
  // If any layer is Soloed, only Soloed layers render!
  const anySolo = allLayers.some((l) => l.type !== 'folder' && l.solo);
  if (anySolo && !layer.solo) return false;
  return true;
}

export function getLayerEffectiveOpacity(layer: DrawingLayer, allLayers: DrawingLayer[], frame: number,
  baseOpacity = getInterpolatedLayerTransform(layer, frame).opacity): number {
  let opacity = baseOpacity;
  for (const parent of ancestors(layer, allLayers)) {
    opacity *= parent.opacity;
  }
  return Math.max(0, Math.min(1, opacity));
}

export { getEffectiveCelSourceFrame, getEffectiveFrameStrokes } from './frameIndex.ts';

/**
 * Zero-phase bidirectional Gaussian smoothing (Clip Studio / SAI style — eliminates hand tremor & digitizer waves
 * while preserving exact start/end points and zero lag/skew!)
 */
