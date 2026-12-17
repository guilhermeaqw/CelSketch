import { useHarmonyStore } from './useHarmonyStore';
import { retainSceneImages } from '../utils/layerResolver';
import { registerFilteredImageStacks, retainFilteredImages } from '../utils/filteredImageCache';

export function watchSceneMemory() {
  const getStacks = () => {
    const { openScenes, activeSceneId, layers } = useHarmonyStore.getState();
    return openScenes.map(tab => tab.id === activeSceneId ? layers : tab.layers);
  };
  const unregister = registerFilteredImageStacks(getStacks);
  let pending: number | undefined;
  const unsubscribe = useHarmonyStore.subscribe((next, previous) => {
    if (next.openScenes.length >= previous.openScenes.length || pending !== undefined) return;
    pending = requestIdleCallback(() => {
      pending = undefined;
      retainFilteredImages(retainSceneImages(getStacks()));
    }, { timeout: 1500 });
  });
  return () => {
    unsubscribe();
    unregister();
    if (pending !== undefined) cancelIdleCallback(pending);
  };
}
