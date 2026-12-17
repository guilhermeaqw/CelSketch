import type { DrawingLayer } from '../types/harmony';

// A folder disclosure changes the saved layer list but never the rendered
// pixels. Link only this exact transition, never infer equivalence from IDs.
// Every actual edit creates a fresh unregistered array. Flatten the link so
// repeated clicks cannot retain a chain of prior UI states.
const artwork = new WeakMap<DrawingLayer[], DrawingLayer[]>();

export function artworkLayers(layers: DrawingLayer[]) {
  return artwork.get(layers) ?? layers;
}

export function toggleDisclosure(layers: DrawingLayer[], id: string) {
  const index = layers.findIndex(layer => layer.id === id && layer.type === 'folder');
  if (index < 0) return layers;
  const next = layers.slice();
  next[index] = { ...layers[index], collapsed: !layers[index].collapsed };
  artwork.set(next, artworkLayers(layers));
  return next;
}
