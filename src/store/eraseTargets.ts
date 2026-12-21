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
  // Resolve shared ancestry once. -1 blocks descendants, 1 selects them.
  const ancestry = new Map<string, number>();
  function parentState(id?: string | null): number {
    if (!id) return 0;
    const known = ancestry.get(id);
    if (known !== undefined) return known;
    ancestry.set(id, -1);
    const folder = byId.get(id);
    if (!folder || folder.locked || !folder.visible) return -1;
    const state = parentState(folder.parentId) || Number(selected.has(id));
    ancestry.set(id, state);
    return state;
  }
  for (const layer of layers) {
    if (layer.type !== 'drawing' || layer.adjustment || layer.locked || !layer.visible || (solo && !layer.solo)) continue;
    const state = parentState(layer.parentId);
    if (state < 0 || (!state && !selected.has(layer.id))) continue;
    if (getEffectiveFrameStrokes(layer, currentFrame).length) targets.add(layer.id);
  }
  return targets;
}
