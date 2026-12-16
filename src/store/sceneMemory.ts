import { useHarmonyStore } from './useHarmonyStore';
import { retainSceneImages } from '../utils/layerResolver';
import { retainFilteredImages } from '../utils/filteredImageCache';

export function watchSceneMemory() {
  let pending: number | undefined;
  const unsubscribe = useHarmonyStore.subscribe((next, previous) => {
    if (next.openScenes.length >= previous.openScenes.length || pending !== undefined) return;
    pending = requestIdleCallback(() => {
      pending = undefined;
      const state = useHarmonyStore.getState();
      const stacks = state.openScenes.map(tab => tab.id === state.activeSceneId ? state.layers : tab.layers);
      retainFilteredImages(retainSceneImages(stacks));
    }, { timeout: 1500 });
  });
  return () => {
    unsubscribe();
    if (pending !== undefined) cancelIdleCallback(pending);
  };
}
