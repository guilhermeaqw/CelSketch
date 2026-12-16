import { useMemo } from 'react';
import { layerClips } from '../layerClips';
import { usePanelLayers } from '../LayerThumbnail';

export function useTimelineRows() {
  const layers = usePanelLayers('timeline');
  const clips = useMemo(() => layerClips(layers), [layers]);

  // Filter out children of collapsed folders
  const visibleRows = useMemo(() => {
    const collapsed = new Set(layers.filter(l => l.type === 'folder' && l.collapsed).map(l => l.id));
    return layers.filter(layer => !layer.parentId || !collapsed.has(layer.parentId));
  }, [layers]);

  return { layers, clips, visibleRows };
}
