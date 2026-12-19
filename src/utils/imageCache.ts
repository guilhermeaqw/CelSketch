import { getEffectiveFrameStrokes } from './frameIndex.ts';
import { enforceMemoryBudget, memorySliceBytes, registerGovernedCache } from './memoryGovernor.ts';
import type { DrawingLayer, Stroke } from '../types/harmony';

// Cache LRU de imagens decodificadas (derivado: a fonte é o dataUrl do
// documento). O teto principal é em BYTES decodificados (largura*altura*4)
// dentro da fatia 'image' do governador (48 MiB no perfil normal); a
// contagem máxima continua como teto secundário para muitas imagens pequenas.
// Uma única imagem maior que a fatia é mantida sozinha: ela é a superfície
// de trabalho atual e despejá-la só forçaria um novo decode imediato.
const MAX_IMAGE_CACHE = 480;
interface Entry { img: HTMLImageElement; bytes: number }
const imageCache = new Map<string, Entry>();
let imageBytes = 0;

function decodedBytes(img: HTMLImageElement) {
  const bytes = (img.naturalWidth || 0) * (img.naturalHeight || 0) * 4;
  return Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
}

function account(entry: Entry) {
  const bytes = decodedBytes(entry.img);
  imageBytes += bytes - entry.bytes;
  entry.bytes = bytes;
}

function drop(url: string) {
  const entry = imageCache.get(url);
  if (!entry) return 0;
  imageCache.delete(url);
  imageBytes -= entry.bytes;
  return entry.bytes;
}

function trimImageCache() {
  const cap = memorySliceBytes('image');
  while (imageCache.size > 1 && (imageCache.size > MAX_IMAGE_CACHE || imageBytes > cap)) {
    drop(imageCache.keys().next().value!);
  }
}

function evictImageBytes(bytesToFree: number) {
  let freed = 0;
  while (freed < bytesToFree && imageCache.size > 1) {
    freed += drop(imageCache.keys().next().value!);
  }
  return freed;
}

export function imageCacheStats() {
  return { count: imageCache.size, bytes: imageBytes, capBytes: memorySliceBytes('image') };
}

// Keep freshly cropped pixels available only until the matching PNG decodes.
// The canvas is already valid, so decoding it must not invalidate every cel.
const pendingCrops = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
let pendingBytes = 0;
export function pendingCrop(image: HTMLImageElement) {
  return pendingCrops.get(image);
}

registerGovernedCache({
  id: 'image',
  priority: 30,
  estimateBytes: () => imageBytes + pendingBytes,
  evict: evictImageBytes
});

// Keep an export's decoded images alive independently of the interactive LRU.
const exportsInProgress = new Set<Map<string, HTMLImageElement>>();
export function exportImages() {
  const held = new Map<string, HTMLImageElement>();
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
    preload: (layers: DrawingLayer[], start: number, end: number, strict = false) =>
      preloadFrameImages(layers, start, end, held).then(() => {
        if (strict) for (const image of held.values()) {
          if (!image.complete || !image.naturalWidth) throw Error('Não foi possível carregar uma das imagens.');
        }
      }),
    release() { exportsInProgress.delete(held); held.clear(); }
  };
}

export function bandAssetsReady(layer: DrawingLayer, frame: number) {
  if (layer.type === 'folder') return true;
  for (const stroke of getEffectiveFrameStrokes(layer, frame)) {
    if (stroke.pressureMapping?.stamp) return false;
    if (!stroke.imageDataUrl) continue;
    const img = imageCache.get(stroke.imageDataUrl)?.img;
    if (!img?.complete || !img.naturalWidth) return false;
  }
  return true;
}

export function getCachedImage(dataUrl: string, crop?: HTMLCanvasElement, allowSingleLargeCrop = false): HTMLImageElement {
  for (const held of exportsInProgress) {
    const cached = held.get(dataUrl);
    if (cached) return cached;
  }
  const hit = imageCache.get(dataUrl);
  if (hit) {
    // Refresh LRU order; account now in case it finished decoding meanwhile.
    imageCache.delete(dataUrl);
    imageCache.set(dataUrl, hit);
    account(hit);
    trimImageCache();
    return hit.img;
  }
  const img = new Image();
  const bytes = crop ? crop.width * crop.height * 4 : 0;
  // A full-resolution Liquify result can exceed the shared crop budget on its own.
  const singleCrop = allowSingleLargeCrop && pendingBytes === 0;
  if (crop && (singleCrop || pendingBytes + bytes <= 16 * 1024 * 1024)) {
    pendingCrops.set(img, crop);
    pendingBytes += bytes;
    img.onload = img.onerror = () => {
      pendingCrops.delete(img);
      pendingBytes -= bytes;
      crop.width = 0;
      img.onload = img.onerror = null;
    };
  } else {
    img.onload = () => window.dispatchEvent(new Event('celsketch:image-loaded'));
  }
  // Bytes só são conhecidos após o decode: contabiliza e apara no load.
  img.addEventListener?.('load', () => {
    const entry = imageCache.get(dataUrl);
    if (entry?.img !== img) return;
    account(entry);
    trimImageCache();
    enforceMemoryBudget();
  });
  img.src = dataUrl;
  const entry: Entry = { img, bytes: 0 };
  imageCache.set(dataUrl, entry);
  account(entry);
  trimImageCache();
  enforceMemoryBudget();
  return img;
}

/**
 * Preload and decode all image strokes in the requested frame range directly into imageCache
 * so exports, thumbnails, and previews never skip Paint Bucket fills or imported images.
 */
export async function preloadFrameImages(
  layers: DrawingLayer[],
  startFrame?: number,
  endFrame?: number, held?: Map<string, HTMLImageElement>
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
    for (const url of [...imageCache.keys()]) {
      if (!urls.has(url)) drop(url);
    }
  }
  return Array.from(imageCache.values(), entry => entry.img);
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
