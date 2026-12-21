import type { DrawingLayer } from '../types/harmony';
import { getEffectiveFrameStrokes } from '../utils/frameIndex';

type Selection = {
  layers: DrawingLayer[];
  activeLayerId: string;
  selectedLayerIds: string[];
  currentFrame: number;
};

// Undefined means a regular single-layer gesture. An empty set blocks the gesture.
export function eraseTargets({ layers, activeLayerId, selectedLayerIds, currentFrame }: Selection) {
  const multiple = selectedLayerIds?.length > 1 && selectedLayerIds.includes(activeLayerId);
  if (!multiple && layers.find(l => l.id === activeLayerId)?.type !== 'folder') return;
  const selected = new Set(multiple ? selectedLayerIds : [activeLayerId]);
  const byId = new Map(layers.map(l => [l.id, l]));
  const solo = layers.some(l => l.solo && l.type !== 'folder');
  const targets = new Set<string>();
  for (const layer of layers) {
    if (layer.type !== 'drawing' || layer.adjustment || layer.locked || !layer.visible || (solo && !layer.solo)) continue;
    let included = selected.has(layer.id);
    let parent = layer.parentId;
    const seen = new Set<string>();
    while (parent) {
      const folder = byId.get(parent);
      if (!folder || folder.locked || !folder.visible || seen.has(parent)) {
        included = false;
        break;
      }
      seen.add(parent);
      included ||= selected.has(parent);
      parent = folder.parentId;
    }
    if (included && getEffectiveFrameStrokes(layer, currentFrame).length) targets.add(layer.id);
  }
  return targets;
}
