import { applyHslToCanvas, HsvAdjustment } from './hsvUtils';
import { applyLevelsToCanvas, LevelsAdjustment } from './levelsUtils';

const MAX_BYTES = 256 * 1024 * 1024;
const entries = new Map<string, { canvas: HTMLCanvasElement; bytes: number }>();
let usedBytes = 0;

// layerResolver creates a distinct element per source. Avoid retaining large data URLs.
const identities = new WeakMap<HTMLImageElement, number>();
let nextId = 0;

export function getFilteredImage(
  img: HTMLImageElement,
  hsvSteps: HsvAdjustment[],
  levelsSteps: LevelsAdjustment[]
): HTMLCanvasElement {
  const hsvKey = hsvSteps.map((st) => `${st.h},${st.s},${st.v},${st.colorize ? 1 : 0}`).join('|');
  const lvlKey = levelsSteps
    .map((st) => `${st.blackPoint},${st.gamma},${st.whitePoint},${st.brightness},${st.contrast}`)
    .join('|');
  let id = identities.get(img);
  if (id === undefined) {
    id = ++nextId;
    identities.set(img, id);
  }
  const key = id + ':' + hsvKey + '#' + lvlKey;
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
  if (!bytes || bytes > MAX_BYTES) return out;
  while (entries.size >= 64 || usedBytes + bytes > MAX_BYTES) {
    const [oldKey, oldest] = entries.entries().next().value!;
    entries.delete(oldKey);
    usedBytes -= oldest.bytes;
    oldest.canvas.width = oldest.canvas.height = 0;
  }
  entries.set(key, { canvas: out, bytes });
  usedBytes += bytes;
  return out;
}

export function retainFilteredImages(images: HTMLImageElement[]) {
  const retained = new Set(images.map(image => identities.get(image)));
  for (const [key, entry] of entries) {
    if (retained.has(Number.parseInt(key, 10))) continue;
    entries.delete(key);
    usedBytes -= entry.bytes;
    entry.canvas.width = entry.canvas.height = 0;
  }
}
