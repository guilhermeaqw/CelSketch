import type { DrawingLayer } from '../types/harmony';

export function insertAboveActiveLayer(
  layers: DrawingLayer[],
  activeLayerId: string,
  newLayer: DrawingLayer
): DrawingLayer[] {
  const activeIdx = layers.findIndex((l) => l.id === activeLayerId);
  if (activeIdx === -1) {
    return [newLayer, ...layers];
  }
  const activeLayer = layers[activeIdx];
  const itemToInsert: DrawingLayer =
    activeLayer.parentId && !newLayer.parentId
      ? { ...newLayer, parentId: activeLayer.parentId }
      : newLayer;
  const next = [...layers];
  next.splice(activeIdx, 0, itemToInsert);
  return next;
}
