import type { Stroke } from '../types/harmony';
import type { LayerBitmapCache } from './layerHistoryCache.ts';
import { registerGovernedCache, requestMemoryEnforce } from './memoryGovernor.ts';

// Borrow the current bitmap synchronously. Never retain an evictable surface.
const mounted = new Set<LayerBitmapCache>();
export function exposeStageBitmaps(cache: LayerBitmapCache) {
  mounted.add(cache);
  return () => { mounted.delete(cache); };
}

export function thumbnailSource(id: string, frame: number, strokes: Stroke[], width: number, height: number) {
  for (const cache of mounted) {
    const entry = cache.get(id + ':' + frame + ':base');
    if (entry?.strokesRef === strokes && entry.width === width && entry.height === height &&
        entry.canvas.width === width && entry.canvas.height === height &&
        !entry.canvas.getContext('2d')?.isContextLost?.() && !strokes.some(s => s.tool === 'image' || s.pressureMapping?.stamp)) {
      return entry.canvas;
    }
  }
}

// Governador: estima os bitmaps montados e, sob pressão, despeja apenas
// checkpoints de histórico (derivados; o replay os reconstrói). Bitmaps
// base visíveis nunca são despejados por aqui.
registerGovernedCache({
  id: 'layerHistory',
  priority: 40,
  estimateBytes: () => {
    let bytes = 0;
    for (const cache of mounted) {
      for (const entry of cache.values()) bytes += entry.canvas.width * entry.canvas.height * 4;
    }
    return bytes;
  },
  evict: (bytesToFree) => {
    let freed = 0;
    for (const cache of mounted) {
      for (const [key, entry] of cache) {
        if (freed >= bytesToFree) return freed;
        if (!entry.checkpoint) continue;
        freed += entry.canvas.width * entry.canvas.height * 4;
        cache.delete(key);
        entry.canvas.width = entry.canvas.height = 0;
      }
    }
    return freed;
  }
});

const accesses = new WeakMap<LayerBitmapCache, number>();

export function bitmapAccessTick(cache: LayerBitmapCache) {
  return accesses.get(cache) ?? 0;
}

export function nextBitmapAccessTick(cache: LayerBitmapCache) {
  const tick = bitmapAccessTick(cache) + 1;
  accesses.set(cache, tick);
  return tick;
}

// The compositor already owns these pixels. Keep checkpoints, active cels
// and cache hits. A lookup after composition protects the new owner.
export function trimComposedBases(cache: LayerBitmapCache, fromTick: number, throughTick: number, capacity: number) {
  // Rows include folders, hidden cels and empty layers. Only bitmap requests
  // consume slots. Discarding a fitting band forces full replay on the next pick.
  if (throughTick - fromTick <= capacity) return;
  for (const [key, entry] of cache) {
    if (!key.endsWith(':base') || entry.checkpoint || entry.costly || entry.reused !== false ||
        entry.lastUse === undefined || entry.lastUse <= fromTick || entry.lastUse > throughTick) continue;
    cache.delete(key);
    entry.canvas.width = entry.canvas.height = 0;
  }
}

const grownSizes = new WeakMap<LayerBitmapCache, number>();

// A new layer bitmap (or checkpoint) grew the retained set: ask for the
// global eviction at idle, never in the middle of painting or at pen-up.
export function noteCacheGrowth(cache: LayerBitmapCache) {
  if (cache.size > (grownSizes.get(cache) ?? 0)) requestMemoryEnforce();
  grownSizes.set(cache, cache.size);
}
