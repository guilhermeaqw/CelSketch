import { useMemo } from 'react';
import { compositionOrder } from '../../utils/adjustmentStack';
import { usePanelLayers } from '../LayerThumbnail';

export function useTimelineRows() {
  const layers = usePanelLayers('timeline');
  const clips = useMemo(() => {
    const byChild = new Map<string, (typeof layers)[number]>();
    const bases = new Set<string>();
    let base: (typeof layers)[number] | undefined;
    for (const item of compositionOrder(layers.filter(l => l.type !== 'camera').reverse())) {
      if (!item.clippingMask) {
        base = item.type === 'drawing' && !item.adjustment ? item : undefined;
      } else if (base) {
        byChild.set(item.id, base);
        bases.add(base.id);
      }
    }
    return { byChild, bases };
  }, [layers]);

  // Filter out children of collapsed folders
  const visibleRows = useMemo(() => {
    const collapsed = new Set(layers.filter(l => l.type === 'folder' && l.collapsed).map(l => l.id));
    return layers.filter(layer => !layer.parentId || !collapsed.has(layer.parentId));
  }, [layers]);

  return { layers, clips, visibleRows };
}
