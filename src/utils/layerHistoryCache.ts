import { heldOrigin } from '../store/heldCel.ts';
import { isDirectStrokeAppend } from '../store/historyBudget.ts';
import type { Stroke } from '../types/harmony';
import { independentOfImages } from './strokeAssets.ts';
import { strokeBounds } from '../tiles/eligibility.ts';
import { clearLiveAdoption, pendingLiveAdoption, watchAdoptedCanvas } from './liveAdoption.ts';
import { nextBitmapAccessTick, noteCacheGrowth } from './layerBitmapGovernor.ts';
import { noteAdoptionTaken, noteAdoptionReplay, noteAdoptionReplayOnce } from '../tiles/paintStats.ts';
export { clearLiveAdoption, offerLiveAdoption, pendingLiveAdoption, type LiveAdoption } from './liveAdoption.ts';
export { bitmapAccessTick, exposeStageBitmaps, thumbnailSource, trimComposedBases } from './layerBitmapGovernor.ts';

interface Bitmap {
  strokesRef: Stroke[];
  width: number;
  height: number;
  imgTick: number;
  canvas: HTMLCanvasElement;
  checkpoint?: boolean;
  lastUse?: number;
  reused?: boolean;
  costly?: boolean;
  skips?: number;
}

export type LayerBitmapCache = Map<string, Bitmap>;

function createBitmapCanvas(cache: LayerBitmapCache) {
  const canvas = document.createElement('canvas');
  canvas.addEventListener?.('contextrestored', () => {
    for (const [key, entry] of cache) {
      if (entry.canvas === canvas) cache.delete(key);
    }
  });
  return canvas;
}

function matchesPrefix(prefix: Stroke[], strokes: Stroke[]) {
  if (isDirectStrokeAppend(prefix, strokes)) return true;
  if (prefix.length > strokes.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (prefix[i] !== strokes[i]) return false;
  }
  return true;
}

// Only restore tiles whose retained pixels already match the checkpoint.
function undoRegion(current: Bitmap, strokes: Stroke[], start: number) {
  const { strokesRef, width, height } = current;
  if (strokesRef.length <= strokes.length || strokesRef.length - start > 17 ||
      !matchesPrefix(strokes, strokesRef)) return;
  const bounds = (s: Stroke) => {
    const ratio = s.minSizeRatio ?? 0;
    return ratio >= 0 && ratio <= 1 ? strokeBounds(s) : null;
  };
  // Several undos can land before the next paint. Cover every removed mark.
  let left = width, top = height, maxX = 0, maxY = 0;
  for (let i = strokes.length; i < strokesRef.length; i++) {
    const box = bounds(strokesRef[i]);
    if (!box) return;
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  const tile = 128;
  const x = Math.max(0, Math.floor(left / tile) * tile);
  const y = Math.max(0, Math.floor(top / tile) * tile);
  const right = Math.min(width, Math.ceil(maxX / tile) * tile);
  const bottom = Math.min(height, Math.ceil(maxY / tile) * tile);
  if (right <= x || bottom <= y || (right-x)*(bottom-y) > width*height/2) return;
  for (let i = start; i < strokes.length; i++) {
    const b = bounds(strokes[i]);
    if (!b || (b.x < right && b.y < bottom && b.x+b.width > x && b.y+b.height > y)) return;
  }
  return { x, y, w: right-x, h: bottom-y };
}

// Keep a short replay tail for the active cel. Checkpoints share the ordinary
// LRU budget and are evicted before any visible layer or onion-skin bitmap.
export function cachedLayer(
  cache: LayerBitmapCache, key: string, strokes: Stroke[], width: number, height: number,
  imgTick: number, capacity: number, allowCheckpoint: boolean,
  paint: (ctx: CanvasRenderingContext2D, stroke: Stroke) => void,
  protectedKey?: string
): HTMLCanvasElement {
  const tick=nextBitmapAccessTick(cache);
  let current = cache.get(key);
  if (current && current.imgTick !== imgTick && current.strokesRef === strokes &&
      independentOfImages(strokes)) current.imgTick = imgTick;
  const valid = (entry: Bitmap | undefined): entry is Bitmap =>
    !!entry && entry.width === width && entry.height === height && entry.imgTick === imgTick;
  if (current) cache.delete(key);
  const origin = !current && key.endsWith(':base') && heldOrigin(strokes);
  if (origin) {
    const prefix = key.slice(0,key.lastIndexOf(':',key.length-6)+1);
    for (const [id, entry] of cache) {
      if (!id.startsWith(prefix) || !id.endsWith(':base') || !valid(entry) ||
          entry.strokesRef !== origin || entry.canvas.getContext('2d')?.isContextLost?.()) continue;
      // Transfer ownership instead of allocating a second document-size canvas.
      cache.delete(id);
      current = entry;
      break;
    }
  }
  if (valid(current) && current.strokesRef === strokes) {
    current.lastUse=tick;
    current.skips=0;
    current.reused=true;
    cache.set(key, current);
    return current.canvas;
  }

  function takeSpare(onlyCheckpoint: boolean) {
    for (const [id, entry] of cache) {
      if (entry.checkpoint) {
        cache.delete(id);
        return entry.canvas;
      }
    }
    if (onlyCheckpoint) return;
    // A sequential stack larger than the budget wipes a pure LRU on every
    // redraw. Recycle one cold slot instead of evicting each next visible cel.
    // Age entries out quickly after a tab, frame or infinite viewport change.
    let victim: string | undefined;
    let priority = Infinity;
    for (const [id,entry] of cache) {
      if (id === protectedKey && valid(entry) && cache.size > 1) continue;
      if (!valid(entry)) { victim = id; break; }
      // Age only under eviction pressure. Hundreds of samples of the same
      // stroke must not make the entire rest of the scene cold.
      entry.skips = (entry.skips ?? 0) + 1;
      const stale = entry.skips > Math.max(64, capacity * 4);
      const rank = stale ? 0 : entry.costly ? 3 : entry.reused ? 2 : 1;
      // Recycle the newest cheap scratch slot on a sequential scan. Among
      // hot surfaces retain normal least-recently-used ordering.
      if (rank < priority || (rank === priority && rank === 1)) {
        victim = id;
        priority = rank;
      }
    }
    if(victim===undefined)return;
    const canvas=cache.get(victim)!.canvas;
    cache.delete(victim);
    return canvas;
  }

  function prepare(canvas = createBitmapCanvas(cache)) {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    return canvas;
  }

  const adoption = pendingLiveAdoption(cache);
  // Same validation as before, split so a refusal records its reason
  // (the stroke then replays below). The offer stays pending on refusal,
  // exactly as before; the reason is counted once per offered buffer.
  const adoptionRefusal = !adoption?.ready || adoption.key !== key ? '' :
    adoption.width !== width || adoption.height !== height ? 'tamanho-mudou' :
    adoption.imgTick !== imgTick ? 'imagem-mudou' :
    adoption.canvas.width !== width || adoption.canvas.height !== height ? 'canvas-redimensionado' :
    adoption.canvas === current?.canvas ? 'canvas-ja-e-base' :
    adoption.canvas.getContext('2d')?.isContextLost?.() ? 'contexto-perdido' :
    strokes.length !== adoption.baseCount + 1 ? 'contagem-mudou' :
    strokes[adoption.baseCount]?.id !== adoption.strokeId ? 'traco-diferente' :
    adoption.baseCount > 0 &&
      strokes[adoption.baseCount - 1]?.points !== adoption.baseLastPoints ? 'base-mudou' : '';
  if (adoptionRefusal) noteAdoptionReplayOnce(adoption!, adoptionRefusal);
  if (adoption?.ready && adoption.key === key && !adoptionRefusal) {
    clearLiveAdoption(cache);
    const checkpointKey = key + ':history';
    const checkpoint = cache.get(checkpointKey);
    const checkpointUsable = valid(checkpoint) && matchesPrefix(checkpoint.strokesRef, strokes);
    // A usable checkpoint is kept while its replay tail stays short. Once
    // the tail passes the replay-refresh threshold (or no usable checkpoint
    // exists), renew it by promoting the previous base bitmap: it already
    // holds exactly the prefix before the adopted stroke, so the tail
    // resets to one with no full-canvas copy on pen-up and no idle copy to
    // race the next stroke. Without this, adopted strokes grew the tail
    // without bound and undo replayed every one of them. The retired
    // checkpoint surface becomes the live buffer, keeping the retained
    // surface count flat; with no retired surface, mirror the replay
    // refresh budget (free slot, or recycle another checkpoint only).
    const lost = (canvas: HTMLCanvasElement) => !!canvas.getContext('2d')?.isContextLost?.();
    const renew = allowCheckpoint && capacity > 1 && adoption.baseCount >= 8 &&
      valid(current) && current.strokesRef.length === adoption.baseCount &&
      matchesPrefix(current.strokesRef, strokes) && !lost(current.canvas) &&
      (!checkpointUsable || strokes.length - checkpoint.strokesRef.length > 16);
    let replacement: HTMLCanvasElement | undefined;
    if (renew) {
      if (checkpoint && checkpoint.canvas !== current!.canvas &&
          checkpoint.canvas !== adoption.canvas && !lost(checkpoint.canvas)) {
        replacement = checkpoint.canvas;
      } else if (checkpoint || cache.size + 2 <= capacity) {
        replacement = createBitmapCanvas(cache);
      } else if (cache.size + 1 <= capacity) {
        replacement = takeSpare(true);
      }
      if (replacement && lost(replacement)) {
        replacement.width = replacement.height = 0;
        replacement = createBitmapCanvas(cache);
      }
    }
    if (renew && replacement) {
      if (checkpoint && replacement !== checkpoint.canvas &&
          checkpoint.canvas !== current!.canvas && checkpoint.canvas !== adoption.canvas) {
        checkpoint.canvas.width = checkpoint.canvas.height = 0;
      }
      cache.set(checkpointKey, { canvas: current!.canvas, strokesRef: current!.strokesRef,
        width, height, imgTick, checkpoint: true });
    } else {
      replacement = current?.canvas;
      while (!replacement && cache.size >= capacity) replacement = takeSpare(false);
      if (checkpoint && !checkpointUsable) {
        cache.delete(checkpointKey);
        checkpoint.canvas.width = checkpoint.canvas.height = 0;
      }
    }
    watchAdoptedCanvas(cache, adoption.canvas);
    adoption.swap(replacement ?? createBitmapCanvas(cache));
    const costly = strokes.length > 1 || (strokes[0]?.points?.length ?? 0) > 128;
    cache.set(key, { canvas: adoption.canvas, strokesRef: strokes, width, height, imgTick,
      lastUse: tick, reused: allowCheckpoint || !!current, costly });
    noteCacheGrowth(cache);
    noteAdoptionTaken();
    return adoption.canvas;
  }
  if (adoption && adoption.key === key && strokes.length > adoption.baseCount &&
      strokes[adoption.baseCount]?.id !== adoption.strokeId) {
    // A different stroke landed on this cel; the offered buffer is stale.
    // A ready offer was already counted above with its refusal reason.
    if (!adoption.ready) noteAdoptionReplay('oferta-obsoleta');
    clearLiveAdoption(cache);
  }

  let surface = current?.canvas;
  while (cache.size >= capacity) {
    const spare = takeSpare(false)!;
    if (!surface) surface = spare;
    else spare.width = spare.height = 0;
  }
  const canvas = prepare(surface);
  const ctx = canvas.getContext('2d')!;
  const checkpointKey = key + ':history';
  let checkpoint = cache.get(checkpointKey);
  const append = valid(current) && (current.strokesRef === origin || matchesPrefix(current.strokesRef, strokes));
  let start = append ? current!.strokesRef.length : 0;
  // An append preserves a known prefix. On replay, discard obsolete strokes
  // and release the surface unless this render will reuse it below.
  let spareCheckpoint: HTMLCanvasElement | undefined;
  if (checkpoint && (!valid(checkpoint) || ((!append || origin) && !matchesPrefix(checkpoint.strokesRef, strokes)))) {
    cache.delete(checkpointKey);
    spareCheckpoint = checkpoint.canvas;
    checkpoint = undefined;
  }
  if (!append) {
    const region = allowCheckpoint && key.endsWith(':base') && valid(current) &&
      !ctx.isContextLost?.() && !checkpoint?.canvas.getContext('2d')?.isContextLost?.() &&
      undoRegion(current, strokes, checkpoint?.strokesRef.length ?? 0);
    if (region) {
      const { x, y, w, h } = region;
      ctx.clearRect(x, y, w, h);
      if (checkpoint) ctx.drawImage(checkpoint.canvas, x, y, w, h, x, y, w, h);
      start = strokes.length;
    } else {
      ctx.clearRect(0, 0, width, height);
      if (checkpoint) {
        ctx.drawImage(checkpoint.canvas, 0, 0);
        start = checkpoint.strokesRef.length;
      }
    }
  }

  // Avoid copying a full canvas on every pen-up. A cold render seeds a
  // checkpoint eight strokes back; long append runs refresh it periodically.
  const saveAt = start === 0 ? strokes.length - 8 : Math.max(start, strokes.length - 8);
  const refresh = allowCheckpoint && capacity > 1 && saveAt >= 8 &&
    (!start || !valid(checkpoint) || strokes.length - checkpoint.strokesRef.length > 16);
  if (spareCheckpoint && !refresh) spareCheckpoint.width = spareCheckpoint.height = 0;
  for (let i = start; i < strokes.length; i++) {
    if (refresh && i === saveAt) {
      const spare = checkpoint?.canvas ?? spareCheckpoint ?? (cache.size + 1 >= capacity ? takeSpare(true) : undefined);
      if (spare || cache.size + 1 < capacity) {
        const copy = prepare(spare);
        const target = copy.getContext('2d')!;
        target.clearRect(0, 0, width, height);
        target.drawImage(canvas, 0, 0);
        cache.set(checkpointKey, { canvas: copy, strokesRef: strokes.slice(0, i),
          width, height, imgTick, checkpoint: true });
      }
    }
    paint(ctx, strokes[i]);
  }
  // Prefer keeping multi-stroke cels and long paths within the slot cap.
  const costly = strokes.length > 1 || (strokes[0]?.points?.length ?? 0) > 128;
  cache.set(key, { canvas, strokesRef: strokes, width, height, imgTick, lastUse:tick,
    reused:allowCheckpoint || !!current, costly });
  noteCacheGrowth(cache);
  return canvas;
}
