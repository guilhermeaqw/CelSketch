import type { DrawingLayer } from '../types/harmony';
import type { HarmonyState } from '../store/types';
import type { LiveFilter } from '../store/liveFilters';
import type { LevelsAdjustment } from '../utils/levelsUtils';
import { createMask } from '../store/paintMask';
import { usePostComparison } from './canvas/postComparison';

// Mirror addEffectLayer on the supplied view (the navigator can omit paper).
export function previewLevels(state: HarmonyState, kind: 'contrast' | 'levels',
  value: LevelsAdjustment, allFrames: boolean) {
  return previewFilter(state,{kind,value},allFrames);
}
export function previewFilter(state:HarmonyState, effect:LiveFilter, allFrames:boolean){
  const { activeLayerId, selectedLayerIds, currentFrame } = state;
  const ids = new Set(selectedLayerIds.includes(activeLayerId) ? selectedLayerIds : [activeLayerId]);
  const filter = { ...effect, frame: allFrames ? undefined : currentFrame };
  const preview = (source: DrawingLayer[]) => {
    const parents = new Map(source.map(layer => [layer.id, layer.parentId]));
    const added: string[] = [];
    let layers = source.flatMap(layer => {
      if (!ids.has(layer.id) || layer.locked || layer.paintMask ||
          layer.type === 'camera' || layer.type === 'peg') return [layer];
      let parent = layer.parentId;
      for (let i = 0; parent && i < source.length; i++, parent = parents.get(parent)) {
        if (ids.has(parent)) return [layer];
      }
      const adjustment: DrawingLayer = {
        id: 'levels-preview-' + layer.id, type: 'drawing', adjustment: true,
        name: effect.kind === 'blur' ? 'Desfoque' : effect.kind === 'contrast' ? 'Contraste' : 'Níveis', frames: {},
        visible: true, locked: false, solo: false, opacity: 1, tagColor: '#9386fa',
        parentId: layer.parentId, nodeX: layer.nodeX, nodeY: layer.nodeY - 100,
        clippingMask: !layer.adjustment || !!layer.clippingMask,
        effects: { blur: 0, glow: 0, glowColor: '#38bdf8', dropShadow: false, filter }
      };
      added.push(adjustment.id);
      return [adjustment, layer];
    });
    if (!allFrames && state.activeSelectionPolys?.length) {
      for (const id of added) {
        // Only consume the masked layers. Never pass document history to the draft.
        layers = createMask({ ...state, layers, activeLayerId: id, selectedLayerIds: [id],
          undoStack: [], redoStack: [] }, 'mask-' + id).layers ?? layers;
      }
    }
    return added.length ? layers : source;
  };
  const previous = usePostComparison.getState().preview;
  usePostComparison.setState({ preview });
  return () => {
    if (usePostComparison.getState().preview === preview) {
      usePostComparison.setState({ preview: previous });
    }
  };
}
