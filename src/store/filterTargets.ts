import type { DrawingLayer } from '../types/harmony';

// Layers a color filter (Ctrl+U HSV, Levels) applies to: every selected
// drawing layer that can be edited, expanding selected folders to their
// contents recursively, so selecting several layers (or a folder) and
// pressing Ctrl+U adjusts all of them, not just the active one. A locked
// folder shields its contents, same rule as layer transforms. When the
// selection does not include the active layer it is stale, so fall back
// to the active layer alone (same rule as layer transforms).
export function isFilterTarget(layer: DrawingLayer | undefined): layer is DrawingLayer {
  return !!layer && layer.type === 'drawing' && !layer.locked && !layer.adjustment;
}

export function filterTargetIds(
  layers: DrawingLayer[],
  activeLayerId: string,
  selectedLayerIds: string[] | undefined
): Set<string> {
  const selected = new Set(
    selectedLayerIds?.includes(activeLayerId) ? selectedLayerIds : [activeLayerId]
  );
  const byId = new Map(layers.map((layer) => [layer.id, layer]));
  const targets = new Set<string>();
  for (const layer of layers) {
    if (!isFilterTarget(layer)) continue;
    let included = selected.has(layer.id);
    let parent = layer.parentId;
    const seen = new Set<string>();
    while (parent) {
      const folder = byId.get(parent);
      if (!folder || folder.type !== 'folder') break;
      if (folder.locked || seen.has(parent)) {
        included = false;
        break;
      }
      seen.add(parent);
      included ||= selected.has(parent);
      parent = folder.parentId;
    }
    if (included) targets.add(layer.id);
  }
  return targets;
}
