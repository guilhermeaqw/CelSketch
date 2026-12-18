import { getEffectiveFrameStrokes } from './frameIndex.ts';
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
    async prepareFrame(layers: DrawingLayer[], frame: number) {
      const urls = new Set<string>();
      for (const layer of layers) {
        if (layer.type !== 'folder') collectImageUrls(getEffectiveFrameStrokes(layer, frame), urls);
      }
      for (const url of held.keys()) if (!urls.has(url)) held.delete(url);
      await loadImages(urls, held);
    },
    preload:(layers:DrawingLayer[],start:number,end:number,strict=false)=>preloadFrameImages(layers,start,end,held).then(()=>{
      if(strict)for(const image of held.values()){
        if(!image.complete || !image.naturalWidth)throw Error('Não foi possível carregar uma das imagens.');
      }
    }),
    release(){exportsInProgress.delete(held);held.clear()}
  };
}

const MAX_IMAGE_CACHE = 480;
const imageCache = new Map<string, HTMLImageElement>();

export function bandAssetsReady(layer: DrawingLayer, frame: number) {
  if (layer.type === 'folder') return true;
  for (const stroke of getEffectiveFrameStrokes(layer, frame)) {
    if (stroke.pressureMapping?.stamp) return false;
    if (!stroke.imageDataUrl) continue;
    const img = imageCache.get(stroke.imageDataUrl);
    if (!img?.complete || !img.naturalWidth) return false;
  }
  return true;
}

// Keep freshly cropped pixels available only until the matching PNG decodes.
// The canvas is already valid, so decoding it must not invalidate every cel.
const pendingCrops = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
let pendingBytes = 0;
export function pendingCrop(image: HTMLImageElement) {
  return pendingCrops.get(image);
}

export function getCachedImage(dataUrl: string, crop?: HTMLCanvasElement, allowSingleLargeCrop = false): HTMLImageElement {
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
  const bytes = crop ? crop.width * crop.height * 4 : 0;
  // A full-resolution Liquify result can exceed the shared crop budget on its own.
  const singleCrop = allowSingleLargeCrop && pendingBytes === 0;
  if (crop && (singleCrop || pendingBytes + bytes <= 16 * 1024 * 1024)) {
    const image = img;
    pendingCrops.set(image, crop);
    pendingBytes += bytes;
    image.onload = image.onerror = () => {
      pendingCrops.delete(image);
      pendingBytes -= bytes;
      crop.width = 0;
      image.onload = image.onerror = null;
    };
  } else {
    img.onload = () => window.dispatchEvent(new Event('celsketch:image-loaded'));
  }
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
      collectImageUrls(strokes || [], urls);
    }
  }
  await loadImages(urls, held);
}

function collectImageUrls(strokes: Stroke[], urls: Set<string>) {
  for (const stroke of strokes) {
    const stamp = stroke.pressureMapping?.stamp;
    stamp?.frames.forEach(url => urls.add(url));
    stamp?.overlays?.forEach(layer => layer.frames.forEach(url => urls.add(url)));
    if (stroke.tool === 'image' && stroke.imageDataUrl) urls.add(stroke.imageDataUrl);
  }
}

// Keep shared assets resident. Exports pin their own references independently.
export function retainSceneImages(stacks: DrawingLayer[][]) {
  const urls = new Set<string>();
  if (imageCache.size) {
    for (const layers of stacks) for (const layer of layers) {
      for (const strokes of Object.values(layer.frames ?? {})) collectImageUrls(strokes ?? [], urls);
    }
    for (const url of imageCache.keys()) {
      if (!urls.has(url)) imageCache.delete(url);
    }
  }
  return Array.from(imageCache.values());
}

async function loadImages(urls: Set<string>, held?: Map<string, HTMLImageElement>) {
  // Avoid launching hundreds of simultaneous decodes for animated stamps.
  const queue = urls.values();
  async function worker() {
    for (const url of queue) {
      const img = getCachedImage(url);
      held?.set(url, img);
      if (img.complete) continue;
      await new Promise<void>(resolve => {
        const finish = () => {
          img.removeEventListener('load', finish);
          img.removeEventListener('error', finish);
          resolve();
        };
        img.addEventListener('load', finish, { once: true });
        img.addEventListener('error', finish, { once: true });
      });
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, urls.size) }, worker));
}

function parentIndex(layers: DrawingLayer[], id: string): number {
  for (let i = 0; i < layers.length; i++) {
    if (layers[i].id === id) return i;
  }
  return -1;
}

// Only nested groups need cycle tracking. For deep imports, stop scanning
// the stack at every level. Both collections live only for this traversal.
function* outerAncestors(layer: DrawingLayer, parent: DrawingLayer, layers: DrawingLayer[]) {
  const seen = new Set([layer.id, parent.id]);
  let id = parent.parentId;
  let byId: Map<string, DrawingLayer> | undefined;
  // A deep chain near the front is cheap to scan. Build an index only
  // after doing the equivalent of eight full scans.
  let scanBudget = 8 * layers.length;
  while (id && !seen.has(id)) {
    if (!byId && scanBudget <= 0) {
      byId = new Map();
      // Match the first occurrence, as parentIndex does for duplicate IDs.
      for (let i = layers.length - 1; i >= 0; i--) byId.set(layers[i].id, layers[i]);
    }
    let next: DrawingLayer | undefined;
    if (byId) {
      next = byId.get(id);
    } else {
      const index = parentIndex(layers, id);
      if (index < 0) return;
      scanBudget -= index + 1;
      next = layers[index];
    }
    if (!next) return;
    seen.add(id);
    yield next;
    id = next.parentId;
  }
}

export function isLayerEffectivelyVisible(layer: DrawingLayer, allLayers: DrawingLayer[], soloActive?: boolean): boolean {
  if (layer.type === 'folder' || !layer.visible) return false;
  const id = layer.parentId;
  let parent: DrawingLayer | undefined;
  if (!id || id === layer.id) {
    return !!layer.solo || !(soloActive ?? allLayers.some(candidate => candidate.solo && candidate.type !== 'folder'));
  }
  if (soloActive && !layer.solo) return false;
  if (layer.solo || soloActive === false) {
    parent = allLayers[parentIndex(allLayers, id)];
  } else {
    // Look for the immediate parent during the mandatory solo scan.
    for (let i = 0; i < allLayers.length; i++) {
      const candidate = allLayers[i];
      if (candidate.solo && candidate.type !== 'folder') return false;
      if (!parent && candidate.id === id) {
        if (!candidate.visible) return false;
        parent = candidate;
      }
    }
  }
  if (!parent) return true;
  if (!parent.visible) return false;
  if (parent.parentId) {
    for (const ancestor of outerAncestors(layer, parent, allLayers)) {
      if (!ancestor.visible) return false;
    }
  }
  return true;
}

export function getLayerEffectiveOpacity(layer: DrawingLayer, allLayers: DrawingLayer[], frame: number,
  baseOpacity = getInterpolatedLayerTransform(layer, frame).opacity): number {
  let opacity = baseOpacity;
  const id = layer.parentId;
  const parent = id && id !== layer.id ? allLayers[parentIndex(allLayers, id)] : undefined;
  if (parent) {
    opacity *= parent.opacity;
    if (parent.parentId) {
      for (const ancestor of outerAncestors(layer, parent, allLayers)) {
        opacity *= ancestor.opacity;
      }
    }
  }
  return Math.max(0, Math.min(1, opacity));
}

export { getEffectiveCelSourceFrame, getEffectiveFrameStrokes } from './frameIndex.ts';

/**
 * Zero-phase bidirectional Gaussian smoothing (Clip Studio / SAI style — eliminates hand tremor & digitizer waves
 * while preserving exact start/end points and zero lag/skew!)
 */
