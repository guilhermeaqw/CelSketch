import { registerGovernedCache } from '../../utils/memoryGovernor.ts';
import type { TileBackdrop } from './tileBackdrop.ts';
import type { DistantBand } from './distantBand.ts';
import type { DrawingLayer } from '../../types/harmony';

export type Band = { revision?: object; shareable?: boolean; context: CanvasRenderingContext2D; ready: boolean };
export type Share = { layers: DrawingLayer[]; frame: number; ready: (layer: DrawingLayer, frame: number) => boolean };
export type BandRange = { start: number; end: number; band: Band };

export interface BandSurfaceSet {
  bands: (Band | undefined)[];
  tiles: TileBackdrop;
  distant?: DistantBand;
}

// Governador: as bandas tinham orçamento próprio de 64 MiB fora do teto
// global. Agora somam todas as instâncias montadas (bandas + tiles +
// redução distante) e despejam sob pressão, da superfície mais barata de
// reconstruir para a mais cara. Despejar só força repintura no próximo
// desenho; nunca toca documento.
const mounted = new Set<{ bytes: () => number; evict: (bytesToFree: number) => number }>();
registerGovernedCache({
  id: 'bands',
  priority: 35,
  estimateBytes: () => {
    let bytes = 0;
    for (const composition of mounted) bytes += composition.bytes();
    return bytes;
  },
  evict: (bytesToFree) => {
    let freed = 0;
    for (const composition of mounted) {
      if (freed >= bytesToFree) break;
      freed += composition.evict(bytesToFree - freed);
    }
    return freed;
  }
});

export function exposeBandComposition(composition: { bytes: () => number; evict: (bytesToFree: number) => number }) {
  mounted.add(composition);
  return () => { mounted.delete(composition); };
}

/** Superfícies retidas: bandas, checkpoint, tiles e redução distante. */
export function bandSurfaceBytes(set: BandSurfaceSet) {
  let bytes = set.tiles.bytes() + (set.distant?.bytes?.() ?? 0);
  for (const band of set.bands) {
    if (band) bytes += band.context.canvas.width * band.context.canvas.height * 4;
  }
  return bytes;
}

/** Despejo do governador: distante, banda de cima, checkpoint, banda de baixo, tiles. */
export function evictBandSurfaces(set: BandSurfaceSet, bytesToFree: number) {
  let freed = 0;
  const dropBand = (slot: number) => {
    const band = set.bands[slot];
    if (!band) return;
    freed += band.context.canvas.width * band.context.canvas.height * 4;
    band.context.canvas.width = band.context.canvas.height = 0;
    set.bands[slot] = undefined;
  };
  if (set.distant?.bytes?.()) {
    freed += set.distant.bytes();
    set.distant.clear();
  }
  if (freed < bytesToFree) dropBand(1);
  if (freed < bytesToFree) dropBand(2);
  if (freed < bytesToFree) dropBand(0);
  if (freed < bytesToFree && set.tiles.bytes()) {
    freed += set.tiles.bytes();
    set.tiles.clear();
  }
  return freed;
}

export function clearBandSurfaces(set: BandSurfaceSet) {
  set.tiles.clear();
  set.distant?.clear();
  for (const band of set.bands) {
    if (band) band.context.canvas.width = band.context.canvas.height = 0;
  }
  set.bands = [];
}

/** Consumers borrow each native band synchronously. A new draw revokes all ranges. */
export function borrowBand(
  shared: Share | undefined, ranges: BandRange[], previous: DrawingLayer[],
  layers: DrawingLayer[], frame: number, first: DrawingLayer
) {
  if (!shared || shared.layers !== layers || shared.frame !== frame) return;
  for (const range of ranges) {
    const { start, end, band } = range;
    if (!band.ready || !band.shareable || band.context.isContextLost?.()) continue;
    let from = start;
    while (from < end && previous[from].type === 'folder') from++;
    if (from < end && previous[from] === first) {
      return { revision: band.revision, canvas: band.context.canvas, ordered: previous, from, end };
    }
  }
}

/**
 * A jump crossing a checkpoint can snapshot the extended prefix for a
 * reverse switch. Paints layers [offset, checkpoint) into the band (or
 * restores the cached checkpoint) and retains the snapshot in slot 2.
 * Returns false on context loss, with the checkpoint discarded; the caller
 * then paints the whole range directly.
 */
export function paintCheckpointPrefix(
  set: BandSurfaceSet, ctx: CanvasRenderingContext2D, width: number, height: number,
  start: number, offset: number, checkpoint: number,
  paint: (ctx: CanvasRenderingContext2D, start: number, end: number) => void
) {
  const cached = set.bands[2];
  const discardCheckpoint = () => {
    const old = set.bands[2];
    if (old) old.context.canvas.width = 0;
    set.bands[2] = undefined;
    return false;
  };
  if (offset === start && cached?.ready && !cached.context.isContextLost?.()) {
    ctx.drawImage(cached.context.canvas, 0, 0);
    if (cached.context.isContextLost?.() || ctx.isContextLost?.()) return discardCheckpoint();
    return true;
  }
  if (offset < checkpoint) paint(ctx, offset, checkpoint);
  if (ctx.isContextLost?.()) return discardCheckpoint();
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const context = copy.getContext('2d');
  if (context && !context.isContextLost?.()) {
    context.drawImage(ctx.canvas, 0, 0);
    if (ctx.isContextLost?.() || context.isContextLost?.()) {
      copy.width = 0;
      return discardCheckpoint();
    }
    const entry = { context, ready: true };
    copy.addEventListener('contextrestored', () => { entry.ready = false; });
    set.bands[2] = entry;
  }
  return true;
}
