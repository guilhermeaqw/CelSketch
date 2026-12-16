import type { DrawingLayer } from '../types/harmony';

/** 'all' = all visible layers, 'active' = current layer, 'other' = all visible except current, or any specific layer.id */
export type SmartFillReference = string;

export function buildSmartStrategies(
  reference: SmartFillReference,
  layers: DrawingLayer[]
): Array<{ ref: SmartFillReference; darkLines: boolean; tag?: string }> {
  const isSpecificLayer =
    reference !== 'all' &&
    reference !== 'active' &&
    reference !== 'other' &&
    layers.some((l) => l.id === reference && l.type === 'drawing');

  if (isSpecificLayer) {
    // User explicitly picked a Lineart layer! Respect it strictly first, then dark-line on it!
    return [
      { ref: reference, darkLines: false },
      { ref: reference, darkLines: true, tag: 'traço escuro' }
    ];
  }
  const strategies: Array<{ ref: SmartFillReference; darkLines: boolean; tag?: string }> = [
    { ref: reference === 'active' || reference === 'other' ? reference : 'all', darkLines: false }
  ];
  if (reference !== 'other') {
    strategies.push({
      ref: 'other',
      darkLines: false,
      tag: reference === 'active' ? 'outras camadas' : 'lineart de outras camadas'
    });
  }
  strategies.push({ ref: 'all', darkLines: true, tag: 'traço escuro' });
  return strategies;
}

export function buildFinerGapSchedule(baseGap: number, autoRescue: boolean): number[] {
  const g0 = Math.max(0, Math.round(baseGap));
  const list = [g0];
  if (!autoRescue) return list;
  // Finer increments keep sharp anime hair spikes & fingers crisp while still rescuing wide sketch gaps!
  for (const step of [g0 + 6, g0 + 14, g0 + 24, 46]) {
    const clamped = Math.min(48, step);
    if (clamped > list[list.length - 1]) list.push(clamped);
  }
  return list;
}
