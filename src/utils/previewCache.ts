import type { DrawingLayer, HarmonyProjectData } from '../types/harmony';
import { getEffectiveCelSourceFrame, isLayerEffectivelyVisible, preloadFrameImages, renderFrameToCanvas } from './canvasRenderer';

export interface CachedAnimPreview {
  frames: string[];
  fps: number;
  step: number;
  updatedAt: number;
}

const DB_NAME = 'celsketch_preview_cache_v1';
const STORE_NAME = 'previews';
const MAX_PREVIEW_FRAMES = 24;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openPreviewDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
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
        resolve(val && Array.isArray(val.frames) && val.frames.length > 0 ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedPreview(filePath: string, preview: CachedAnimPreview): Promise<void> {
  const db = await openPreviewDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(preview, filePath);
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
function frameVisualSignature(layers: DrawingLayer[], frame: number): string {
  let sig = '';
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!isLayerEffectivelyVisible(l, layers)) continue;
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
    const effKey = getEffectiveCelSourceFrame(l, frame);
    sig += `${i}:${effKey ?? 'b'}|`;
  }
  return sig;
}

/**
 * Fast, non-blocking, hold-frame-deduplicated preview generator.
 * Streams early frames via `onPartial` so hover playback starts almost immediately,
 * and caches the final result into IndexedDB for 0ms playback next time!
 */
export async function buildProjectPreviewFrames(
  parsed: Pick<HarmonyProjectData, 'layers' | 'width' | 'height' | 'fps' | 'playStart' | 'playEnd'>,
  options?: {
    isCancelled?: () => boolean;
    onPartial?: (preview: CachedAnimPreview) => void;
  }
): Promise<CachedAnimPreview | null> {
  const layers = parsed.layers;
  const width = parsed.width || 1920;
  const height = parsed.height || 1080;
  if (!layers || layers.length === 0) return null;

  const projectFps = Math.max(1, Math.min(60, Number(parsed.fps) || 24));
  let minF = Infinity;
  let maxF = 1;
  for (const l of layers) {
    if (l.type === 'folder' || !isLayerEffectivelyVisible(l, layers)) continue;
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

  await preloadFrameImages(layers, startF, maxF);
  if (options?.isCancelled?.()) return null;

  const src = document.createElement('canvas');
  const thumb = document.createElement('canvas');
  thumb.width = 240;
  thumb.height = Math.max(2, Math.round((240 * height) / Math.max(1, width)));
  const tctx = thumb.getContext('2d');
  if (!tctx) return null;

  const frames: string[] = [];
  const renderedBySig = new Map<string, string>();
  let rendersSinceYield = 0;

  for (let f = startF; f <= maxF; f += step) {
    if (options?.isCancelled?.()) return null;
    const sig = frameVisualSignature(layers, f);
    let dataUrl = renderedBySig.get(sig);
    if (!dataUrl) {
      renderFrameToCanvas(src, layers, f, width, height, '#ffffff');
      tctx.clearRect(0, 0, thumb.width, thumb.height);
      tctx.drawImage(src, 0, 0, thumb.width, thumb.height);
      dataUrl = thumb.toDataURL('image/jpeg', 0.68);
      renderedBySig.set(sig, dataUrl);
      rendersSinceYield++;
    }
    frames.push(dataUrl);

    // Stream early frames so hover playback starts moving after just 3 frames instead of waiting for all frames!
    if (options?.onPartial && (frames.length === 3 || frames.length === 8 || frames.length === 14)) {
      options.onPartial({ frames: [...frames], fps: projectFps, step, updatedAt: Date.now() });
    }
    if (rendersSinceYield >= 2) {
      rendersSinceYield = 0;
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return {
    frames,
    fps: projectFps,
    step,
    updatedAt: Date.now()
  };
}
