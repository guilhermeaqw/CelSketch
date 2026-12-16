import type { DrawingLayer } from '../types/harmony';
import { compositionOrder } from '../utils/adjustmentStack';

export function layerClips(layers: DrawingLayer[]) {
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
}
