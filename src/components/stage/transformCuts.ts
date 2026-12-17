import { artworkLayers } from '../../store/layerPresentation';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { appendHistoryStrokes, pushHistory } from '../../store/historyBudget';
import { cloneStrokesWithNewIds, makeSnapshot, splitCelDurationsAt } from '../../store/storeHelpers';
import { canEditStrokes } from '../../store/slices/strokeSlice';
import type { useStageSurfaces } from './useStageSurfaces';
import { getEffectiveCelSourceFrame } from '../../utils/frameIndex';
import type { Point, Stroke } from '../../types/harmony';
import { cutTransformSelection } from './transformSource';

type Cut = NonNullable<ReturnType<typeof cutTransformSelection>>;
export type TransformCuts = ReturnType<typeof collectCuts>;

export function collectCuts(polygons: Point[][], inverted: boolean) {
  const state = useHarmonyStore.getState();
  const { layers, activeLayerId, selectedLayerIds, currentFrame, canvasWidth, canvasHeight } = state;
  const selected = new Set(selectedLayerIds.includes(activeLayerId) ? selectedLayerIds : [activeLayerId]);
  const items = new Map<string, Cut>();
  for (const layer of layers) {
    if (!selected.has(layer.id) || !canEditStrokes(layer)) continue;
    const source = getEffectiveCelSourceFrame(layer, currentFrame);
    const strokes = layer.frames[source];
    if (!strokes?.length) continue;
    const cut = cutTransformSelection(strokes, polygons, inverted, canvasWidth, canvasHeight,
      state.activeArtLayer, state.swatches.find(s => s.id === state.activeSwatchId) ?? state.swatches[0]);
    if (cut) items.set(layer.id, cut);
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
