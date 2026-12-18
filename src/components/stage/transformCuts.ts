import { artworkLayers } from '../../store/layerPresentation';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { appendHistoryStrokes, pushHistory } from '../../store/historyBudget';
import { cloneStrokesWithNewIds, makeSnapshot, splitCelDurationsAt } from '../../store/storeHelpers';
import { collectTransformLayers } from './transformLayers';
import type { useStageSurfaces } from './useStageSurfaces';
import { getEffectiveCelSourceFrame } from '../../utils/frameIndex';
import type { Point, Stroke } from '../../types/harmony';
import { cutTransformSelection } from './transformSource';

type Cut = NonNullable<ReturnType<typeof cutTransformSelection>>;
export type TransformCuts = ReturnType<typeof collectCuts>;

export function collectCuts(polygons: Point[][], inverted: boolean) {
  const state = useHarmonyStore.getState();
  const { layers, currentFrame, canvasWidth, canvasHeight } = state;
  const items = new Map<string, Cut>();
  for (const [id, strokes] of collectTransformLayers(state).items) {
    const cut = cutTransformSelection(strokes, polygons, inverted, canvasWidth, canvasHeight,
      state.activeArtLayer, state.swatches.find(s => s.id === state.activeSwatchId) ?? state.swatches[0]);
    if (cut) items.set(id, cut);
  }
  return { items, polygons, inverted, layers, currentFrame, scene: state.activeSceneId };
}

export function applyCuts(cuts: TransformCuts, surfaces: ReturnType<typeof useStageSurfaces>, map: (stroke: Stroke) => Stroke[]) {
  let changed = false;
  useHarmonyStore.setState(state => {
    const frame = cuts.currentFrame;
    if (state.activeSceneId !== cuts.scene || state.currentFrame !== frame || artworkLayers(state.layers) !== artworkLayers(cuts.layers)) return state;
    const layers = state.layers.map(layer => {
      const cut = cuts.items.get(layer.id);
      if (!cut) return layer;
      const source = getEffectiveCelSourceFrame(layer, frame);
      const bitmap = surfaces.layerBitmapCacheRef.current.get(layer.id + ':' + source + ':base');
      const resident = !state.infiniteCanvas && bitmap && bitmap.imgTick === surfaces.imageTick &&
        bitmap.strokesRef === layer.frames[source] && bitmap.canvas.width === state.canvasWidth &&
        bitmap.canvas.height === state.canvasHeight && !bitmap.canvas.getContext('2d')?.isContextLost?.()
        ? bitmap.canvas : undefined;
      const image = cut.image(resident, surfaces.imageTick);
      if (!image) return layer;
      changed = true;
      const direct = layer.frames[frame];
      const base = direct ?? cloneStrokesWithNewIds(layer.frames[source], 'st-mat');
      const next = appendHistoryStrokes(base, [cut.eraseMask, ...map(image)]);
      return {
        ...layer, frames: { ...layer.frames, [frame]: next },
        celDurations: direct ? layer.celDurations : splitCelDurationsAt(layer.celDurations, frame, true)
      };
    });
    if (!changed) return state;
    return { layers, isDirty: true, undoStack: pushHistory(state.undoStack, makeSnapshot(state)), redoStack: [] };
  });
  return changed;
}
