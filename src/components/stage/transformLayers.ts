import { artworkLayers } from '../../store/layerPresentation';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { pushHistory } from '../../store/historyBudget';
import { cloneStrokesWithNewIds, makeSnapshot, splitCelDurationsAt } from '../../store/storeHelpers';
import { canEditStrokes } from '../../store/slices/strokeSlice';
import { getEffectiveFrameStrokes } from '../../utils/frameIndex';
import type { Stroke } from '../../types/harmony';

export function collectTransformLayers(state = useHarmonyStore.getState()) {
  const { layers, activeLayerId, selectedLayerIds, currentFrame } = state;
  const selected = new Set(selectedLayerIds.includes(activeLayerId) ? selectedLayerIds : [activeLayerId]);
  const byId = new Map(layers.map(layer => [layer.id, layer]));
  const items = new Map<string, Stroke[]>();
  for (const layer of layers) {
    if (!canEditStrokes(layer)) continue;
    let included = selected.has(layer.id);
    let parent = layer.parentId;
    const seen = new Set<string>();
    while (parent) {
      const folder = byId.get(parent);
      if (!folder || folder.type !== 'folder') break;
      if (folder.locked || seen.has(parent)) {
        included = false;
        break;
      }
      seen.add(parent);
      included ||= selected.has(parent);
      parent = folder.parentId;
    }
    if (!included) continue;
    const strokes = getEffectiveFrameStrokes(layer, currentFrame);
    if (strokes.length) items.set(layer.id, strokes);
  }
  return { items, layers, currentFrame, scene: state.activeSceneId };
}

export type TransformLayers = ReturnType<typeof collectTransformLayers>;

export function applyTransformLayers(target: TransformLayers, map: (strokes: Stroke[]) => Stroke[]) {
  let changed = false;
  useHarmonyStore.setState(state => {
    const frame = target.currentFrame;
    if (!target.items.size || state.activeSceneId !== target.scene || state.currentFrame !== frame ||
        artworkLayers(state.layers) !== artworkLayers(target.layers)) return state;
    const layers = state.layers.map(layer => {
      const strokes = target.items.get(layer.id);
      if (!strokes) return layer;
      const direct = layer.frames[frame];
      const next = map(direct ?? cloneStrokesWithNewIds(strokes, 'st-mat'));
      return {
        ...layer, frames: { ...layer.frames, [frame]: next },
        celDurations: direct ? layer.celDurations : splitCelDurationsAt(layer.celDurations, frame, true)
      };
    });
    changed = true;
    return { layers, isDirty: true, undoStack: pushHistory(state.undoStack, makeSnapshot(state)), redoStack: [] };
  });
  return changed;
}
