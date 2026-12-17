import type { DrawingLayer, PostProcessSettings } from '../types/harmony';
import { DEFAULT_POST_PROCESS } from '../utils/postProcessUtils';
import { getInterpolatedLayerTransform } from '../utils/layerResolver';
import { makeSnapshot } from './storeHelpers';
import { pushHistory } from './historyBudget';
import { useHarmonyStore } from './useHarmonyStore';
import type { HarmonyState } from './types';

export type PostGesture = { last?: DrawingLayer[] };

function change(s: HarmonyState, layers: DrawingLayer[], gesture?: PostGesture) {
  const continuous = gesture?.last === s.layers;
  if (gesture) gesture.last = layers;
  return {
    layers, isDirty: true, redoStack: [],
    undoStack: continuous ? s.undoStack : pushHistory(s.undoStack, makeSnapshot(s))
  };
}

// Older files keep their global pass until explicitly converted or edited.
// Creation and removal of the global pass form one undoable operation.
export function addPostLayer(patch: Partial<PostProcessSettings> = {}, select = true, gesture?: PostGesture) {
  const id = crypto.randomUUID();
  useHarmonyStore.setState(s => {
    const layer: DrawingLayer = {
      id, name: 'Pós-produção', type: 'drawing', adjustment: true, visible: true,
      locked: false, solo: false, opacity: 1, tagColor: '#9386fa', frames: {},
      nodeX: 120, nodeY: 110,
      effects: {blur: 0, curveMid: 128, glow: 0, glowColor: '#38bdf8', dropShadow: false},
      postProcess: {...DEFAULT_POST_PROCESS, ...s.postProcess, enabled: true, ...patch}
    };
    return {
      ...change(s, [layer, ...s.layers], gesture),
      ...(select ? { activeLayerId: id, selectedLayerIds: [id] } : {}),
      postProcess: {...DEFAULT_POST_PROCESS}
    };
  });
  return id;
}

export function editPostLayer(id: string, update: (layer: DrawingLayer, frame: number) => DrawingLayer, gesture?: PostGesture) {
  useHarmonyStore.setState(s => {
    const target = s.layers.find(l => l.id === id);
    if (!target?.postProcess || target.locked) return s;
    const next = update(target, s.currentFrame);
    return change(s, s.layers.map(l => l === target ? next : l), gesture);
  });
}

export function postOpacity(id: string, opacity?: number, gesture?: PostGesture) {
  editPostLayer(id, (layer, frame) => {
    const current = getInterpolatedLayerTransform(layer, frame);
    const keyframes = {...layer.keyframes};
    if (opacity === undefined && keyframes[frame]) {
      delete keyframes[frame];
      return {...layer, keyframes, opacity: current.opacity};
    }
    if (opacity !== undefined && !Object.keys(keyframes).length) return {...layer, opacity};
    keyframes[frame] = {...current, opacity: opacity ?? current.opacity};
    return {...layer, keyframes};
  }, gesture);
}
