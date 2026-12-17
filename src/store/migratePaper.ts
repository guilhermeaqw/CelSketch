import type { HarmonyProjectData } from '../types/harmony';
import { createEmptyDrawing } from './storeHelpers';

export function migratePaper({ layers, layerPaper }: HarmonyProjectData) {
  if (!layers?.length) return [createEmptyDrawing('layer-1', 'Camada 1')];
  if (layerPaper || layers.some(layer => layer.background)) return layers;

  // Before layerPaper, the default Background was an ordinary bottom drawing.
  // Infer it once so renaming or deleting it later respects the user's edits.
  const bottom = layers[layers.length - 1];
  if (bottom.type !== 'drawing' || bottom.background === false || bottom.adjustment ||
      bottom.parentId || !/^(background|bg|fundo)$/i.test(bottom.name?.trim())) return layers;

  return [...layers.slice(0, -1), { ...bottom, background: true }];
}
