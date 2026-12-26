import { glitchInterval, postAtFrame } from './frameGlitch.ts';
import type { DrawingLayer, HarmonyProjectData } from '../types/harmony';
import { getEffectiveCelSourceFrame, isLayerEffectivelyVisible, exportImages } from './layerResolver';
import { frameSlices } from './frameRenderer';
import { registerGovernedCache } from './memoryGovernor.ts';
export interface CachedAnimPreview {
  poster: string;
  frames: string[];
  fps: number;
  step: number;
  updatedAt: number;
  rendererVersion?: number; coverOnly?: boolean;
}
const DB_NAME = 'celsketch_preview_cache_v1';
const STORE_NAME = 'previews';
const MAX_PREVIEW_FRAMES = 24;
let dbPromise: Promise<IDBDatabase | null> | null = null;
// Governador: só observação (IndexedDB é disco; não despeja por pressão de
// RAM). O relatório mostra os bytes da última prévia retida em memória.
let retainedPreviewBytes = 0;
function notePreview(preview: CachedAnimPreview | null) {
  if (preview) retainedPreviewBytes = preview.poster.length + preview.frames.reduce((n, f) => n + f.length, 0);
  return preview;
}
registerGovernedCache({ id: 'preview', priority: 10, observeOnly: true, estimateBytes: () => retainedPreviewBytes });
function openPreviewDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { dbPromise = null; };
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = req.onblocked = () => { dbPromise = null; resolve(null); };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}
export async function getCachedPreview(filePath: string): Promise<CachedAnimPreview | null> {
  const db = await openPreviewDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(filePath);
      req.onsuccess = () => {
        const val = req.result as CachedAnimPreview | undefined;
        resolve(notePreview(val?.rendererVersion===3 && val.poster && Array.isArray(val.frames) && val.frames.length > 0 ? val : null));
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
export async function saveCachedPreview(filePath: string, preview: CachedAnimPreview): Promise<void> {
  notePreview(preview);
  const db = await openPreviewDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({...preview,rendererVersion:3}, filePath);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
export async function deleteCachedPreview(filePath: string): Promise<void> {
  const db = await openPreviewDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(filePath);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
export async function clearAllCachedPreviews(): Promise<void> {
  const db = await openPreviewDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
/**
 * Builds a fingerprint of which cel/keyframe each visible layer is showing at frame `f`.
 * Identical consecutive fingerprints (hold frames on 2s/3s!) reuse the already-encoded JPEG
 * instantly instead of re-rendering 1920x1080 canvases redundantly!
 */
function frameVisualSignature(
  layers: DrawingLayer[], frame: number, solo: boolean, masks: Set<string>, post?: HarmonyProjectData['postProcess']
): string {
  let sig = post ? `g${postAtFrame(post, frame).glitchSeed}|` : '';
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!isLayerEffectivelyVisible(l, layers, solo) && !masks.has(l.id)) continue;
    if (l.type === 'camera') {
      // Camera motion changes every frame if there are >= 2 keyframes or active effects
      const kfCount = l.cameraKeyframes ? Object.keys(l.cameraKeyframes).length : 0;
      const fxCount = l.cameraEffects?.filter((fx) => fx.enabled).length || 0;
      if (kfCount >= 2 || fxCount > 0) return `cam-${frame}`;
      continue;
    }
    if (l.type !== 'drawing') continue;
    const kfCount = l.keyframes ? Object.keys(l.keyframes).length : 0;
    if (kfCount >= 2) return `kf-${l.id}-${frame}`;
    if (l.adjustment && glitchInterval(l.postProcess)) sig += `a${i}:${postAtFrame(l.postProcess, frame)?.glitchSeed}|`;
    const effKey = getEffectiveCelSourceFrame(l, frame);
    sig += `${i}:${effKey ?? 'b'}|`;
  }
  return sig;
}
export function previewCanvas(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return canvas;
}
export function encodePreview(source: HTMLCanvasElement, target: HTMLCanvasElement, quality: number) {
  const ctx = target.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, target.width, target.height);
  return new Promise<string>((resolve,reject)=>{
    target.toBlob(blob=>{
      if (!blob) return reject(new Error('Falha ao gerar a prévia.'));
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.onabort = () => reject(new Error('Prévia cancelada.'));
      reader.readAsDataURL(blob);
    },'image/webp',quality);
  });
}
export function projectPoster(source: HTMLCanvasElement) {
  return encodePreview(source, previewCanvas(source.width, source.height, 1600), 0.94);
}
// Pin just this frame across yields, even when its images exceed the interactive cache.
export async function renderPreviewFrame(
  canvas: HTMLCanvasElement,
  layers: DrawingLayer[],
  frame: number,
  width: number,
  height: number,
  isCancelled?: () => boolean, post?: HarmonyProjectData['postProcess']
): Promise<void> {
  const drawing = () => (globalThis as { __celsketchDrawing?: boolean }).__celsketchDrawing;
  while (drawing()) {
    if (isCancelled?.()) return;
    await new Promise<void>(resolve => setTimeout(resolve, 80));
  }
  const images=exportImages();
  try {
    const loading=images.pinPreview(layers,frame);
    if(loading)await loading;
    if(isCancelled?.())return;
    const slices = frameSlices(canvas, layers, frame, width, height, '#ffffff', true, post, undefined, undefined, true);
    // A task boundary lets input and paint run. Exiting the loop closes the generator.
    for (const _ of slices) {
      do {
        await new Promise<void>(resolve => setTimeout(resolve, drawing() ? 80 : 0));
        if (isCancelled?.()) return;
      } while (drawing());
    }
  } finally { images.release(); }
}
export async function buildProjectPreviewFrames(
  parsed: Pick<HarmonyProjectData, 'layers' | 'width' | 'height' | 'fps' | 'playStart' | 'playEnd' | 'postProcess'>,
  options?: {
    isCancelled?: () => boolean;
    seed?: { frame: number; poster: string; thumb: string };
    coverOnly?: boolean;
    onPartial?: (preview: CachedAnimPreview) => void;
  }
): Promise<CachedAnimPreview | null> {
  const layers = parsed.layers;
  const width = parsed.width || 1920, height = parsed.height || 1080;
  if (!layers || layers.length === 0) return null;
  const projectFps = Math.max(1, Math.min(60, Number(parsed.fps) || 24));
  const solo = layers.some(layer => layer.solo && layer.type !== 'folder');
  const masks = new Set<string>();
  let minF = Infinity;
  const post = parsed.postProcess;
  let maxF = glitchInterval(post) ? parsed.playEnd ?? 1 : 1;
  for (const l of layers) {
    if (l.maskLayerId) masks.add(l.maskLayerId);
    if (l.type === 'folder' || !isLayerEffectivelyVisible(l, layers, solo)) continue;
    if (l.adjustment && glitchInterval(l.postProcess)) maxF = Math.max(maxF, parsed.playEnd ?? 1);
    for (const [k, v] of Object.entries(l.frames || {})) {
      if (Array.isArray(v) && v.length > 0) {
        const fNum = Number(k);
        const dur = l.celDurations?.[fNum] || 1;
        minF = Math.min(minF, fNum);
        maxF = Math.max(maxF, fNum + dur - 1);
      }
    }
    if (l.cameraKeyframes) {
      for (const k of Object.keys(l.cameraKeyframes)) maxF = Math.max(maxF, Number(k));
    }
    if (l.cameraEffects) {
      for (const fx of l.cameraEffects) {
        if (fx.enabled) maxF = Math.max(maxF, fx.startFrame + Math.max(1, fx.duration) - 1);
      }
    }
    if (l.keyframes) {
      for (const k of Object.keys(l.keyframes)) maxF = Math.max(maxF, Number(k));
    }
  }
  const startF = Number.isFinite(minF) ? Math.max(1, typeof parsed.playStart === 'number' ? Math.max(parsed.playStart, 1) : 1) : 1;
  if (typeof parsed.playEnd === 'number' && parsed.playEnd > 0) {
    maxF = Math.min(maxF, parsed.playEnd);
  }
  maxF = Math.max(startF, maxF);
  const span = maxF - startF + 1;
  const step = span <= MAX_PREVIEW_FRAMES ? 1 : Math.ceil(span / MAX_PREVIEW_FRAMES);
  if (options?.isCancelled?.()) return null;
  const src = document.createElement('canvas');
  const thumb = previewCanvas(width, height, 768);
  const posterFrame = Number.isFinite(minF) ? Math.max(startF, Math.min(maxF, minF)) : startF;
  const seed = options?.seed;
  const reuse = seed?.frame === posterFrame;
  if (!reuse) await renderPreviewFrame(src, layers, posterFrame, width, height, options?.isCancelled, post);
  if (options?.isCancelled?.()) return null;
  const poster = reuse ? seed.poster : await projectPoster(src);
  if (options?.isCancelled?.()) return null;
  if(options?.coverOnly)return {coverOnly:true,poster,frames:[poster],fps:projectFps,step,updatedAt:Date.now()};
  const frames: string[] = [];
  const renderedBySig = new Map<string, string>();
  if (seed && seed.frame >= startF && seed.frame <= maxF) {
    renderedBySig.set(frameVisualSignature(layers, seed.frame, solo, masks, post), seed.thumb);
  }
  let rendersSinceYield = 0;
  for (let f = startF; f <= maxF; f += step) {
    if (options?.isCancelled?.()) return null;
    const sig = frameVisualSignature(layers, f, solo, masks, post);
    let dataUrl = renderedBySig.get(sig);
    if (!dataUrl) {
      if (f !== startF || f !== posterFrame) {
        await renderPreviewFrame(src, layers, f, width, height, options?.isCancelled, post);
        if (options?.isCancelled?.()) return null;
      }
      dataUrl = await encodePreview(src, thumb, 0.90);
      if (options?.isCancelled?.()) return null;
      renderedBySig.set(sig, dataUrl);
      rendersSinceYield++;
    }
    frames.push(dataUrl);
    // Stream early frames so hover playback starts moving after just 3 frames instead of waiting for all frames!
    if (options?.onPartial && (frames.length === 3 || frames.length === 8 || frames.length === 14)) {
      options.onPartial({ poster, frames: [...frames], fps: projectFps, step, updatedAt: Date.now() });
    }
    if (rendersSinceYield >= 2) {
      rendersSinceYield = 0;
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return notePreview({ poster, frames, fps: projectFps, step, updatedAt: Date.now() });
}
