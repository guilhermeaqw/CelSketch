import { useMemo } from 'react';
import { layerClips } from '../layerClips';
import { usePanelLayers } from '../LayerThumbnail';

export function useTimelineRows() {
  const layers = usePanelLayers('timeline');
  const clips = useMemo(() => layerClips(layers), [layers]);

  const visibleRows = useMemo(() => {
    if (!layers.some(layer => layer.type === 'folder' && layer.collapsed)) return layers;

    // Index only folders. Imported children can precede their parents.
    const blocked = new Set<string>();
    const children = new Map<string, string[]>();
    for (const layer of layers) {
      if (layer.type !== 'folder') continue;
      const { id, parentId, collapsed } = layer;
      if (collapsed) blocked.add(id);
      if (!parentId) continue;
      const siblings = children.get(parentId);
      if (siblings) siblings.push(id);
      else children.set(parentId, [id]);
    }

    // Set iteration includes newly added folders, visiting each at most once.
    for (const id of blocked) {
      const nested = children.get(id);
      if (nested) for (const child of nested) blocked.add(child);
    }
    return layers.filter(({ parentId }) => !parentId || !blocked.has(parentId));
  }, [layers]);

  return { layers, clips, visibleRows };
}
