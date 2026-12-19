import type { LayerBitmapCache } from './layerHistoryCache.ts';

// Pen-up adoption: while a stroke is drawn incrementally, the live layer
// buffer already holds base + draft pixels. Replaying the whole committed
// stroke into the base bitmap on pen-up is the long-stroke freeze, so the
// painter offers that buffer here and cachedLayer swaps surface ownership
// instead: the live buffer becomes the committed bitmap and the old bitmap
// (or an evicted spare) becomes the new live buffer. Zero new surfaces.
// Only the final delta (stabilizer tail, finalize dab) is painted into the
// buffer before `ready` is set; anything ineligible never offers, and the
// ordinary append replay below stays the fallback.
export interface LiveAdoption {
  key: string;
  strokeId: string;
  baseCount: number;
  // Points identity of the last base stroke, so a materialized held cel
  // (copied headers, shared points) still validates in O(1).
  baseLastPoints?: object;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  imgTick: number;
  ready: boolean;
  swap: (replacement: HTMLCanvasElement) => void;
}

const pendingAdoptions = new WeakMap<LayerBitmapCache, LiveAdoption>();

export function offerLiveAdoption(cache: LayerBitmapCache, adoption: LiveAdoption) {
  pendingAdoptions.set(cache, adoption);
}

export function clearLiveAdoption(cache: LayerBitmapCache, strokeId?: string) {
  const pending = pendingAdoptions.get(cache);
  if (pending && (strokeId === undefined || pending.strokeId === strokeId)) {
    pendingAdoptions.delete(cache);
  }
}

export function pendingLiveAdoption(cache: LayerBitmapCache) {
  return pendingAdoptions.get(cache);
}

// Adopted canvases were not born in createBitmapCanvas; give them the same
// context-restored eviction, once per cache they enter.
const adoptedWatchers = new WeakMap<HTMLCanvasElement, Set<LayerBitmapCache>>();
export function watchAdoptedCanvas(cache: LayerBitmapCache, canvas: HTMLCanvasElement) {
  let caches = adoptedWatchers.get(canvas);
  if (!caches) adoptedWatchers.set(canvas, caches = new Set());
  if (caches.has(cache)) return;
  caches.add(cache);
  canvas.addEventListener?.('contextrestored', () => {
    for (const [key, entry] of cache) {
      if (entry.canvas === canvas) cache.delete(key);
    }
  });
}
