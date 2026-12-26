import type { DrawingLayer, PostProcessSettings } from '../types/harmony';
import { creativeReach } from '../utils/creativePost';
import type { Rect } from './grid';

export type { Rect };

// Spatial reach of one post pass, in document pixels. A changed source
// pixel can only alter output inside dirty+halo, and computing that output
// only samples source inside dirty+2*halo. The bloom term covers the CPU
// path (half-resolution canvas blur, ~3 sigma at half scale = 6*radius at
// full scale), which reaches farther than the GPU blur taps; motion and
// chromatic taps are capped by both implementations. Vignette and grain
// are per-pixel, so they add only the safety pad.
export function postHalo(pp?: PostProcessSettings | null): number {
  if (!pp?.enabled) return 0;
  const active = pp.creativeStyle || (pp.glitchShift??0)>0 || pp.bloomIntensity > 0 || pp.chromaticAberration > 0 ||
    pp.vignette > 0 || (pp.focusBlur??0)>0 || pp.motionBlur > 0 || pp.filmGrain > 0;
  if (!active) return 0;
  const radius = Math.max(2, Math.min(36, (pp.bloomRadius || 14) * 0.5));
  const bloom = pp.bloomIntensity > 0 ? Math.ceil(6 * radius) + 16 : 0;
  const offsets = Math.ceil(Math.min(28, Math.abs(pp.motionBlur || 0)) +
    Math.min(24, Math.abs(pp.chromaticAberration || 0)));
  return (pp.creativeStyle ? creativeReach(pp) : 0) + Math.ceil(pp.glitchShift||0) + Math.ceil(4*Math.min(32,pp.focusBlur||0)) + bloom + offsets + 4;
}

// One adjustment pass: canvas-filter blur (~3 sigma) plus its post pass.
// Tonal curves and masks are per-pixel and add nothing.
export function adjustmentHalo(layer: DrawingLayer): number {
  if (!layer.adjustment || !layer.visible) return 0;
  if(layer.effects?.glow||layer.effects?.dropShadow||layer.effects?.outline?.enabled)return 32768;
  const blur = layer.effects?.blur ? Math.ceil(3 * Math.abs(layer.effects.blur)) + 2 : 0;
  const effect=layer.effects?.filter;
  if(effect?.kind==='blur')return effect.value.mode==='radial'?32768:Math.ceil(4*effect.value.radius)+4;
  return blur + postHalo(layer.postProcess);
}

// Sequential spatial passes accumulate reach: the final changed area is
// dirty plus the sum of every halo the ink passes through.
export function stackHalo(layers: DrawingLayer[], globalPost?: PostProcessSettings | null): number {
  let halo = postHalo(globalPost);
  for (const layer of layers) halo += adjustmentHalo(layer);
  return halo;
}

export function expandRect(rect: Rect, pad: number, width: number, height: number): Rect {
  const x = Math.max(0, Math.floor(rect.x - pad));
  const y = Math.max(0, Math.floor(rect.y - pad));
  const right = Math.min(width, Math.ceil(rect.x + rect.width + pad));
  const bottom = Math.min(height, Math.ceil(rect.y + rect.height + pad));
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

export type RegionalRects = { dirty: Rect; out: Rect; work: Rect; halo: number };

// Output region (dirty+halo) and source work region (out+halo). Returns
// undefined when the regions stop being meaningfully smaller than the
// canvas, so callers fall back to the exact full pass instead of paying
// regional bookkeeping for a full-canvas result.
export function regionalRects(dirty: Rect, halo: number, width: number, height: number): RegionalRects | undefined {
  if (!(dirty.width > 0 && dirty.height > 0 && width > 0 && height > 0)) return;
  if (!Number.isFinite(halo) || halo < 0) return;
  const clipped = expandRect(dirty, 0, width, height);
  if (!(clipped.width > 0 && clipped.height > 0)) return;
  const out = expandRect(clipped, halo, width, height);
  const work = expandRect(out, halo, width, height);
  if (out.width * out.height >= width * height * 0.75) return;
  if (work.width * work.height >= width * height) return;
  return { dirty: clipped, out, work, halo };
}

export function rectContains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height;
}

// A static effect below the active drawing cannot extend changed output.
// A mask source can affect earlier layers, so keep the full reach in that case.
export function strokeStackHalo(stack:DrawingLayer[],id?:string,post?:PostProcessSettings|null){
  if(!id||stack.some(l=>l.maskLayerId===id))return stackHalo(stack,post);
  return stackHalo(stack.slice(Math.max(0,stack.findIndex(l=>l.id===id))),post);
}
