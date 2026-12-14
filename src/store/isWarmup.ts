import type { HarmonyState } from './types';

export function isWarmup(s: Pick<HarmonyState, 'activeSceneId' | 'layers'>) {
  return s.activeSceneId?.startsWith('scene-warmup-') ||
    s.layers.some(layer => layer.id === 'layer-warmup-guide');
}
