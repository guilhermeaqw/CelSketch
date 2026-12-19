import type { DrawingLayer } from '../types/harmony';
import { getEffectiveFrameStrokes } from './frameIndex.ts';
import { isLayerEffectivelyVisible } from './layerState.ts';

// A global adjustment cannot be the alpha source of a clipping group.
// Keep consecutive clips with their painted base even after a drag or import.
export function compositionOrder(bottomUp: DrawingLayer[]) {
  if (!bottomUp.some(l => l.adjustment)) return bottomUp;
  const result: DrawingLayer[] = [], pending: DrawingLayer[] = [];
  for (const layer of bottomUp) {
    if (layer.adjustment && !layer.clippingMask) { pending.push(layer); continue; }
    if (!layer.clippingMask && pending.length) {
      result.push(...pending);
      pending.length = 0;
    }
    result.push(layer);
  }
  return result.concat(pending);
}

export interface DrawnEntry {
  layer: DrawingLayer;
  // Sampled independently of its own visibility, exactly as the renderer does.
  maskSource?: DrawingLayer;
}

export function maskSourceOf(layers: DrawingLayer[], layer: DrawingLayer) {
  const id = layer.maskLayerId;
  return layer.type === 'drawing' && id && id !== layer.id
    ? layers.find(l => l.id === id && l.type === 'drawing' && !l.adjustment)
    : undefined;
}

/**
 * Exactly the layers frameRenderer composites for a frame (non-preview):
 * bottom-up drawing stack, invisible bases drop their clipping group,
 * adjustments drop theirs, invisible clipping children are skipped.
 * Export uses this to load/measure only what can reach the pixels.
 * With `frame` given, an empty non-paper base also drops its clipping
 * children, mirroring drawRawLayer returning false for it; `paper` is the
 * ordered-paper layer for the chosen background, if any.
 */
export function drawnStack(layers: DrawingLayer[], frame?: number, paper?: DrawingLayer): DrawnEntry[] {
  const stack = compositionOrder([...layers].reverse().filter(l => l.type === 'drawing'));
  const solo = layers.some(l => l.solo && l.type !== 'folder');
  const entries: DrawnEntry[] = [];
  const push = (layer: DrawingLayer) => entries.push({ layer, maskSource: maskSourceOf(layers, layer) });
  for (let i = 0; i < stack.length; i++) {
    const layer = stack[i];
    if (layer.clippingMask) continue;
    let j = i + 1;
    while (j < stack.length && stack[j].clippingMask) j++;
    if (!isLayerEffectivelyVisible(layer, layers, solo)) { i = j - 1; continue; }
    if (layer.adjustment) { push(layer); i = j - 1; continue; }
    const children: DrawingLayer[] = [];
    for (let k = i + 1; k < j; k++) {
      if (isLayerEffectivelyVisible(stack[k], layers, solo)) children.push(stack[k]);
    }
    push(layer);
    const basePaints = frame === undefined || layer === paper ||
      getEffectiveFrameStrokes(layer, frame).length > 0;
    if (basePaints) for (const child of children) push(child);
    i = j - 1;
  }
  return entries;
}
