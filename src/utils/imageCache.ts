import { drawnStack } from './drawnStack.ts';
import { getEffectiveFrameStrokes } from './frameIndex.ts';
import { memoryBudgetBytes, memorySliceBytes, registerGovernedCache, requestMemoryEnforce } from './memoryGovernor.ts';
import type { DrawingLayer, Stroke } from '../types/harmony';
const MAX_IMAGE_CACHE = 480;
interface Entry { img: HTMLImageElement; bytes: number }
const imageCache = new Map<string, Entry>();
let imageBytes = 0, visibleBytes = 0, incomingBytes = 0;
function decodedBytes(img: HTMLImageElement) {
  const bytes = (img.naturalWidth || 0) * (img.naturalHeight || 0) * 4;
  return Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
}
function account(entry: Entry, url: string) {
  const bytes = decodedBytes(entry.img);
  const delta = bytes - entry.bytes;
  imageBytes += delta;
  if (delta && visible.has(url)) visibleBytes += delta;
  else if (delta) incomingBytes = bytes;
  entry.bytes = bytes;
  return delta;
}
function drop(url: string) {
  const entry = imageCache.get(url);
  if (!entry) return 0;
  imageCache.delete(url);
  imageBytes -= entry.bytes;
  if (visible.has(url)) visibleBytes -= entry.bytes;
  return entry.bytes;
}
let visible = new Set<string>();
let recentlyVisible=0, recentUntil=0;
let releaseRecent:ReturnType<typeof setTimeout>|undefined;
export function trackVisibleImages(layers: DrawingLayer[], frame: number) {
  const urls = new Set<string>();
  for (const { layer, maskSource } of drawnStack(layers, frame)) {
    collectImageUrls(getEffectiveFrameStrokes(layer, frame), urls);
    if (maskSource) collectImageUrls(getEffectiveFrameStrokes(maskSource, frame), urls);
  }
  visible = urls; incomingBytes = 0;
  visibleBytes = 0;
  for (const url of urls) visibleBytes += imageCache.get(url)?.bytes ?? 0;
  // A visibility toggle may hide a whole painted folder. Keep the previous
  // working set briefly, still evicting hidden images first under pressure.
  if (visibleBytes>=recentlyVisible) {recentUntil=recentlyVisible=0;clearTimeout(releaseRecent);}
  else if (!recentUntil && recentlyVisible>memorySliceBytes('image')) {
    recentUntil=Date.now()+2500;
    clearTimeout(releaseRecent);
    releaseRecent=setTimeout(()=>{recentUntil=recentlyVisible=0;trimImageCache();},2500);
  }
  trimImageCache();
  return () => {
    if (visible !== urls) return;
    if (!recentUntil || visibleBytes>=recentlyVisible) recentlyVisible=visibleBytes;
    visible = new Set(); visibleBytes = 0;
  };
}
function imageLimit() {
  const idle = memorySliceBytes('image');
  // Borrow only for decoded pixels on screen. Leave a small working set
  // for incoming cels, thumbnails and the previous frame.
  const extra = visible.size ? Math.max(idle / 4, incomingBytes) : 0;
  const recent=recentUntil>Date.now() ? recentlyVisible : 0;
  return Math.max(idle, Math.min(Math.max(visibleBytes + extra,recent), Math.floor(memoryBudgetBytes() * .35)));
}
function trimImageCache(bytesToFree = 0) {
  const cap = imageLimit();
  let freed = 0;
  const needsSpace = () => bytesToFree > 0
    ? freed < bytesToFree
    : imageCache.size > MAX_IMAGE_CACHE || imageBytes > cap;
  if (imageCache.size <= 1 || !needsSpace()) return 0;
  for (const key of imageCache.keys()) {
    if (visible.has(key)) continue;
    freed += drop(key);
    if (imageCache.size <= 1 || !needsSpace()) return freed;
  }
  while (imageCache.size > 1 && needsSpace()) {
    freed += drop(imageCache.keys().next().value!);
  }
  return freed;
}
export function imageCacheStats() {
  return { count: imageCache.size, bytes: imageBytes, capBytes: imageLimit() };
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
  evict: trimImageCache
});
// Keep an export's decoded images alive independently of the interactive LRU.
const exportsInProgress = new Set<Map<string, HTMLImageElement>>();
export function exportImages() {
  const held = new Map<string, HTMLImageElement>();
  exportsInProgress.add(held);
  return {
    async prepareFrame(layers: DrawingLayer[], frame: number, visibleOnly = false) {
      const urls = new Set<string>();
      if (visibleOnly) {
        // Export composites only the drawn stack (+ mask sources): decoding
        // hidden/solo-excluded cels per frame is pure waste. Callers that
        // rasterize a single possibly-hidden layer keep the default.
        for (const entry of drawnStack(layers, frame)) {
          collectImageUrls(getEffectiveFrameStrokes(entry.layer, frame), urls);
          if (entry.maskSource) collectImageUrls(getEffectiveFrameStrokes(entry.maskSource, frame), urls);
        }
      } else {
        for (const layer of layers) {
          if (layer.type !== 'folder') collectImageUrls(getEffectiveFrameStrokes(layer, frame), urls);
        }
      }
      for (const url of held.keys()) if (!urls.has(url)) held.delete(url);
      await loadImages(urls, held);
    },
    preload: (layers: DrawingLayer[], start: number, end: number, strict = false, visibleOnly = false) =>
      preloadFrameImages(layers, start, end, held, visibleOnly).then(() => {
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
    // Decode terminou entre visitas: o crescimento entra na contabilidade
    // e o despejo global é pedido em idle, nunca síncrono na pintura.
    if (account(hit, dataUrl) > 0) requestMemoryEnforce();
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
    account(entry, dataUrl);
    trimImageCache();
    requestMemoryEnforce();
  });
  img.src = dataUrl;
  const entry: Entry = { img, bytes: 0 };
  imageCache.set(dataUrl, entry);
  account(entry, dataUrl);
  trimImageCache();
  requestMemoryEnforce();
  return img;
}
/**
 * Preload and decode all image strokes in the requested frame range directly into imageCache
 * so exports, thumbnails, and previews never skip Paint Bucket fills or imported images.
 */
export async function preloadFrameImages(
  layers: DrawingLayer[],
  startFrame?: number,
  endFrame?: number, held?: Map<string, HTMLImageElement>, visibleOnly = false
): Promise<void> {
  const urls = new Set<string>();
  if (visibleOnly && startFrame !== undefined && endFrame !== undefined) {
    // Only cels that can reach the pixels in this range; each distinct cel
    // (by identity, so holds collapse) contributes its URLs once.
    const seen = new Set<Stroke[]>();
    for (let frame = startFrame; frame <= endFrame; frame++) {
      for (const entry of drawnStack(layers, frame)) {
        for (const layer of entry.maskSource ? [entry.layer, entry.maskSource] : [entry.layer]) {
          const strokes = getEffectiveFrameStrokes(layer, frame);
          if (seen.has(strokes)) continue;
          seen.add(strokes);
          collectImageUrls(strokes, urls);
        }
      }
    }
    await loadImages(urls, held);
    return;
  }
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
const celUrls = new WeakMap<Stroke[], readonly string[]>();
export function strokeImageUrls(strokes: Stroke[]): readonly string[] {
  let urls = celUrls.get(strokes);
  if (!urls) {
    const found = new Set<string>();
    for (const stroke of strokes) {
      const stamp = stroke.pressureMapping?.stamp;
      stamp?.frames.forEach(url => found.add(url));
      stamp?.overlays?.forEach(layer => layer.frames.forEach(url => found.add(url)));
      if (stroke.tool === 'image' && stroke.imageDataUrl) found.add(stroke.imageDataUrl);
    }
    urls = [...found];
    celUrls.set(strokes, urls);
  }
  return urls;
}
function collectImageUrls(strokes: Stroke[], urls: Set<string>) {
  for (const url of strokeImageUrls(strokes)) urls.add(url);
}
// Settled (loaded or failed) without starting a decode: raster caches must
// not freeze a still-loading image as missing.
export function imageDecoded(url:string):boolean {
  for (const held of exportsInProgress) {
    const img=held.get(url);
    if (img) return img.complete && img.naturalWidth>0;
  }
  const img=imageCache.get(url)?.img;
  return !!img?.complete && img.naturalWidth>0;
}
export function imageReady(url: string): boolean {
  for (const held of exportsInProgress) {
    const img = held.get(url);
    if (img) return img.complete;
  }
  return imageCache.get(url)?.img.complete ?? false;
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
  if (!imageCache.size) { clearTimeout(releaseRecent);recentlyVisible=recentUntil=0; }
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
