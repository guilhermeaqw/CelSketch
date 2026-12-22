import type { DrawingLayer } from '../types/harmony';

// Scoped to one composition pass. A single source needs only a find, repeated
// references reuse it, and distinct masks share one index in stack order.
export function maskLookup<T extends DrawingLayer>(layers: T[]) {
  let firstId: string | undefined;
  let first: T | undefined;
  let index: Map<string, T> | undefined;
  return (layer: T) => {
    const id = layer.maskLayerId;
    if (layer.type !== 'drawing' || !id || id === layer.id) return;
    if (id === firstId) return first;
    if (!firstId) {
      firstId = id;
      first = layers.find(item => item.id === id && item.type === 'drawing' && !item.adjustment);
      return first;
    }
    if (!index) {
      index = new Map();
      for (const item of layers) {
        if (item.type === 'drawing' && !item.adjustment && !index.has(item.id)) index.set(item.id, item);
      }
    }
    return index.get(id);
  };
}
