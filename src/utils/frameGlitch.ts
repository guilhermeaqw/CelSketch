import type { DrawingLayer, PostProcessSettings } from '../types/harmony';
import type { ExportFrameCache } from './exportFrameCache.ts';

type Post = PostProcessSettings | null | undefined;

export function glitchInterval(pp: Post) {
  if (!pp?.enabled) return 0;
  const style = pp.creativeStyle ?? 0;
  const creative = Number.isInteger(style) && style >= 1 && style <= 7 && (pp.creativeAmount ?? 100) > 0;
  if (!creative && !((pp.glitchShift ?? 0) > 0)) return 0;
  const interval = pp.glitchInterval ?? 0;
  return Number.isInteger(interval) && interval >= 1 && interval <= 12 ? interval : 0;
}

// Timeline frames start at 1. The first exposure keeps the authored seed.
// A stride coprime to 100 visits every seed before repeating.
export function postAtFrame<T extends Post>(pp: T, frame: number): T {
  const interval = glitchInterval(pp);
  if (!interval || !pp) return pp;
  const step = Math.floor(Math.max(0, frame - 1) / interval);
  const seed = Math.min(100, Math.max(1, Math.round(pp.glitchSeed || 1)));
  const glitchSeed = 1 + (seed - 1 + (step % 100) * 37) % 100;
  return glitchSeed === pp.glitchSeed ? pp : { ...pp, glitchSeed };
}

// Keep document and playback identities intact. Only the painter sees these copies.
export function adjustmentsAtFrame(layers: DrawingLayer[], frame: number) {
  let result = layers;
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    if (!layer.adjustment || !layer.postProcess) continue;
    const postProcess = postAtFrame(layer.postProcess, frame);
    if (postProcess === layer.postProcess) continue;
    if (result === layers) result = layers.slice();
    result[i] = { ...layer, postProcess };
  }
  return result;
}

// The cache already compares seeds for the global pass and drawn adjustments.
// Claim using the same derived values as frameSlices, retaining hits within holds.
export function claimExportFrame(cache: ExportFrameCache, ...args: Parameters<ExportFrameCache['claimFrame']>) {
  const [canvas, layers, frame, width, height, bg, camera, post] = args;
  return cache.claimFrame(canvas, adjustmentsAtFrame(layers, frame), frame, width, height,
    bg, camera, postAtFrame(post, frame));
}
