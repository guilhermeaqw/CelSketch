import type { DrawingLayer } from '../types/harmony';
import { applyHslToCanvas, type HsvAdjustment } from './hsvUtils';
import { applyLevelsToCanvas, type LevelsAdjustment } from './levelsUtils';
// Namespace + optional calls: harnesses de teste carregam este cache isolado,
// sem o governador; no app ele sempre existe e impõe a fatia do perfil.
import * as gov from './memoryGovernor';

const MAX_BYTES = 256 * 1024 * 1024;
// Fatia do governador: 96 MiB no eco, 256 MiB (histórico) no normal/alto.
const capBytes = () => gov?.memorySliceBytes?.('filtered') ?? MAX_BYTES;
const entries = new Map<string, { id: number; canvas: HTMLCanvasElement; bytes: number }>();
let usedBytes = 0;

// layerResolver creates a distinct element per source. Avoid retaining large data URLs.
const identities = new WeakMap<HTMLImageElement, number>();
let nextId = 0;

function variantKey(hsvSteps: HsvAdjustment[], levelsSteps: LevelsAdjustment[]) {
  const hsvKey = hsvSteps.map((st) => `${st.h},${st.s},${st.v},${st.colorize ? 1 : 0}`).join('|');
  const lvlKey = levelsSteps
    .map((st) => `${st.blackPoint},${st.gamma},${st.whitePoint},${st.brightness},${st.contrast}`)
    .join('|');
  return hsvKey + '#' + lvlKey;
}

function release(key: string) {
  const entry = entries.get(key)!;
  entries.delete(key);
  usedBytes -= entry.bytes;
  entry.canvas.width = entry.canvas.height = 0;
  if (pending.has(entry.id)) {
    for (const other of entries.values()) if (other.id === entry.id) return;
    pending.delete(entry.id);
  }
}

// Despejo por pressão global: LRU primeiro, sempre mantendo a entrada mais
// recente (é a que o chamador atual vai desenhar). Só cache derivado.
function evictFiltered(bytesToFree: number) {
  let freed = 0;
  while (freed < bytesToFree && entries.size > 1) {
    const oldest = entries.keys().next().value!;
    freed += entries.get(oldest)!.bytes;
    release(oldest);
  }
  return freed;
}
gov?.registerGovernedCache?.({
  id: 'filtered', priority: 20, estimateBytes: () => usedBytes, evict: evictFiltered
});

// Batch changes and read the latest document only at idle, outside the paint loop.
const pending = new Map<number, HTMLImageElement>();
let scheduled: number | undefined;
let readStacks: (() => DrawingLayer[][]) | undefined;

export function registerFilteredImageStacks(getStacks: () => DrawingLayer[][]) {
  readStacks = getStacks;
  return () => {
    if (readStacks !== getStacks) return;
    readStacks = undefined;
    if (scheduled !== undefined) cancelIdleCallback(scheduled);
    scheduled = undefined;
    pending.clear();
  };
}

function checkVariants(id: number, image: HTMLImageElement) {
  if (!readStacks || typeof requestIdleCallback !== 'function' || pending.has(id)) return;
  let count = 0;
  for (const entry of entries.values()) if (entry.id === id) count++;
  if (count < 2) return;
  pending.set(id, image);
  if (scheduled !== undefined) return;
  scheduled = requestIdleCallback(() => {
    try {
      if (!pending.size || !readStacks) return;
      const stacks = readStacks();
      const active = new Map<string, Set<string>>();
      const byId = new Map<number, Set<string>>();
      for (const [id, img] of pending) {
        const url = img.getAttribute('src');
        if (!url) continue;
        const variants = active.get(url) ?? new Set<string>();
        active.set(url, variants);
        byId.set(id, variants);
      }
      for (const stack of stacks) for (const layer of stack) {
        for (const strokes of Object.values(layer.frames ?? {})) for (const stroke of strokes) {
          if (!stroke.imageDataUrl) continue;
          const variants = active.get(stroke.imageDataUrl);
          if (!variants) continue;
          const hsv = stroke.hsvFilters?.length ? stroke.hsvFilters : stroke.hsvFilter ? [stroke.hsvFilter] : [];
          variants.add(variantKey(hsv, stroke.levelsFilters ?? []));
        }
      }
      for (const [key, entry] of entries) {
        const variants = byId.get(entry.id);
        // An unmatched source may belong to a preview or export.
        if (variants?.size && !variants.has(key.slice(key.indexOf(':') + 1))) release(key);
      }
    } finally {
      pending.clear();
      scheduled = undefined;
    }
  }, { timeout: 1500 });
}

export function getFilteredImage(
  img: HTMLImageElement,
  hsvSteps: HsvAdjustment[],
  levelsSteps: LevelsAdjustment[]
): HTMLCanvasElement {
  let id = identities.get(img);
  if (id === undefined) {
    id = ++nextId;
    identities.set(img, id);
  }
  const key = id + ':' + variantKey(hsvSteps, levelsSteps);
  const hit = entries.get(key);
  if (hit) {
    entries.delete(key);
    entries.set(key, hit);
    return hit.canvas;
  }
  const out = document.createElement('canvas');
  let curSrc: HTMLImageElement | HTMLCanvasElement = img;
  if (hsvSteps.length > 0) {
    applyHslToCanvas(curSrc, out, hsvSteps);
    curSrc = out;
  }
  if (levelsSteps.length > 0) {
    applyLevelsToCanvas(curSrc, out, levelsSteps);
  }

  const bytes = out.width * out.height * 4;
  const maxBytes = capBytes();
  if (!bytes || bytes > maxBytes) return out;
  while (entries.size > 0 && (entries.size >= 64 || usedBytes + bytes > maxBytes)) {
    release(entries.keys().next().value!);
  }
  entries.set(key, { id, canvas: out, bytes });
  usedBytes += bytes;
  // Despejo global só em idle: getFilteredImage roda no caminho de pintura.
  gov?.requestMemoryEnforce?.();
  checkVariants(id, img);
  return out;
}

export function retainFilteredImages(images: HTMLImageElement[]) {
  const retained = new Set(images.map(image => identities.get(image)));
  for (const [key, entry] of entries) {
    if (!retained.has(entry.id)) release(key);
  }
  for (const image of images) {
    const id = identities.get(image);
    if (id !== undefined) checkVariants(id, image);
  }
}
