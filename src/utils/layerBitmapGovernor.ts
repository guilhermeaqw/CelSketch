import { samePixels, pixelGroup } from './celIdentity.ts';
import { independentOfImages } from './strokeAssets.ts';
import type { Stroke } from '../types/harmony';
import type { LayerBitmapCache } from './layerHistoryCache.ts';
import { memorySliceBytes, registerGovernedCache, requestMemoryEnforce } from './memoryGovernor.ts';

// Borrow the current bitmap synchronously. Never retain an evictable surface.
const mounted = new Set<LayerBitmapCache>();
export function exposeStageBitmaps(cache: LayerBitmapCache) {
  mounted.add(cache);
  return () => { mounted.delete(cache); };
}

export function thumbnailSource(id: string, frame: number, strokes: Stroke[], width: number, height: number) {
  for (const cache of mounted) {
    let entry = cache.get(id + ':' + frame + ':base');
    if (pixelGroup(strokes) && (!entry || entry.strokesRef!==strokes)) {
      for (const [key, other] of cache) {
        if (!other.checkpoint && key.endsWith(':base') && samePixels(other.strokesRef,strokes)) {
          entry=other;
          break;
        }
      }
    }
    if (entry && samePixels(entry.strokesRef, strokes) && entry.width === width && entry.height === height &&
        entry.canvas.width === width && entry.canvas.height === height &&
        !entry.canvas.getContext('2d')?.isContextLost?.() &&
        (entry.assetsVerified || !strokes.some(s => s.tool === 'image' || s.pressureMapping?.stamp))) {
      return entry.canvas;
    }
  }
}

// The stored transform maps layer coordinates into the stage bitmap. Map
// the preview back into those pixels. Require complete coverage and at least
// twice the displayed resolution, or full working resolution for filters.
export function drawPreviewBitmap(
  ctx: CanvasRenderingContext2D, id: string, frame: number, strokes: Stroke[], target: DOMMatrix, minimumRatio = 1
) {
  const qa = globalThis as typeof globalThis & { __disableSharedProjection?: boolean; __sharedHits?: number };
  if (qa.__disableSharedProjection || !target || target.b || target.c ||
      target.a !== target.d || !(target.a > 0)) return false;
  const prefix = id + ':' + frame + ':base';
  for (const cache of mounted) {
    for (const [key, entry] of cache) {
      if (entry.checkpoint || !samePixels(entry.strokesRef,strokes)) continue;
      const sourceKey=key.endsWith(':base') && pixelGroup(strokes) ? prefix : key;
      if(sourceKey!==prefix && !sourceKey.startsWith(prefix+':')) continue;
      if (!independentOfImages(strokes) && !(entry.assetsVerified && sourceKey===prefix)) continue;
      const matrix = sourceKey === prefix ? [1,0,0,1,0,0] : key.slice(prefix.length + 1).split(',').map(Number);
      const [a,b,c,d,e,f] = matrix;
      if (matrix.length !== 6 || !matrix.every(Number.isFinite) || b || c || a !== d || a < target.a * minimumRatio) continue;
      const ratio = a / target.a;
      const x = e - target.e * ratio, y = f - target.f * ratio;
      const { width, height, canvas } = entry;
      const w = ctx.canvas.width, h = ctx.canvas.height;
      if (!(x >= -1e-6 && y >= -1e-6 && x + w*ratio <= width + 1e-6 && y + h*ratio <= height + 1e-6) ||
          canvas.width !== width || canvas.height !== height || canvas === ctx.canvas) continue;
      const source = canvas.getContext('2d');
      if (!source || source.isContextLost?.()) continue;
      ctx.save();
      try {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(canvas,x,y,w*ratio,h*ratio,0,0,w,h);
      } finally { ctx.restore(); }
      if (typeof qa.__sharedHits === 'number') qa.__sharedHits++;
      return true;
    }
  }
  return false;
}

// Governador: estima os bitmaps montados e, sob pressão, despeja apenas
// checkpoints de histórico (derivados; o replay os reconstrói). Bitmaps
// base visíveis nunca são despejados por aqui.
function mountedBytes(checkpoints: boolean) {
  let bytes = 0;
  for (const cache of mounted) {
    for (const entry of cache.values()) {
      if (!!entry.checkpoint === checkpoints) bytes += entry.canvas.width * entry.canvas.height * 4;
    }
  }
  return bytes;
}

registerGovernedCache({
  id: 'layerBases',
  priority: 40,
  observeOnly: true,
  estimateBytes: () => mountedBytes(false)
});

registerGovernedCache({
  id: 'layerHistory',
  priority: 40,
  estimateBytes: () => mountedBytes(true),
  evict: (bytesToFree) => {
    let freed = 0;
    for (const cache of mounted) {
      for (const [key, entry] of cache) {
        if (freed >= bytesToFree) return freed;
        if (!entry.checkpoint) continue;
        freed += entry.canvas.width * entry.canvas.height * 4;
        cache.delete(key);
        retainedBytes.delete(cache);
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
    retainedBytes.delete(cache);
    entry.canvas.width = entry.canvas.height = 0;
  }
}

const retainedBytes = new WeakMap<LayerBitmapCache, number>();

// Slot limits assume equal dimensions. After a resize, retire larger old
// surfaces only when they push the new working set beyond its byte slice.
export function noteCacheGrowth(cache: LayerBitmapCache) {
  let bytes = 0;
  let workingBytes = 0;
  const tick = bitmapAccessTick(cache);
  for (const entry of cache.values()) {
    const size = entry.width * entry.height * 4;
    bytes += size;
    if (entry.lastUse === tick) workingBytes = size;
  }
  const budget = Math.max(workingBytes, memorySliceBytes('layerBitmaps'));
  if (workingBytes && bytes > budget) {
    for (const [key, entry] of cache) {
      const size = entry.width * entry.height * 4;
      if (size <= workingBytes) continue;
      cache.delete(key);
      entry.canvas.width = entry.canvas.height = 0;
      bytes -= size;
      if (bytes <= budget) break;
    }
  }
  if (bytes > (retainedBytes.get(cache) ?? 0)) requestMemoryEnforce();
  retainedBytes.set(cache, bytes);
}
