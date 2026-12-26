import type { DrawingLayer, Stroke } from '../../types/harmony';
import { eraseTargets } from '../../store/eraseTargets';
import { appendCel, materializeHeld } from '../../store/heldCel';
import { pushHistory } from '../../store/historyBudget';
import { makeSnapshot, resolveEffectiveStrokes, splitCelDurationsAt } from '../../store/storeHelpers';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { getInterpolatedLayerTransform } from '../../utils/layerState';

// The lasso is in document coordinates. Each cel stores its own local strokes.
export function localMask(mask: Stroke, layer: DrawingLayer, frame: number, width: number, height: number) {
  const k = getInterpolatedLayerTransform(layer, frame);
  if (!k.scale) return null;
  if (!k.x && !k.y && !k.rotation && k.scale === 1) return mask;
  const inverse = new DOMMatrix().translate(width / 2 + k.x, height / 2 + k.y)
    .rotate(k.rotation).scale(k.scale).translate(-width / 2, -height / 2).inverse();
  const local = (poly: Stroke['points']) => poly.map(point => {
    const { x, y } = inverse.transformPoint(point);
    return { x, y };
  });
  return { ...mask, points: local(mask.points), extraPolys: mask.extraPolys?.map(local) };
}

export function eraseSelectedDrawings(mask: Stroke) {
  useHarmonyStore.setState(s => {
    const targets = eraseTargets(s);
    if (!targets?.size) return s;
    const frame = s.currentFrame;
    let changed = false;
    const layers = s.layers.map((layer, index) => {
      if (!targets.has(layer.id) || layer.paintMask) return layer;
      const erase = localMask(mask, layer, frame, s.canvasWidth, s.canvasHeight);
      if (!erase) return layer;
      const direct = layer.frames[frame];
      const base = direct ?? materializeHeld(resolveEffectiveStrokes(layer, frame));
      changed = true;
      return {
        ...layer,
        frames: { ...layer.frames, [frame]: appendCel(base, [{ ...erase, id: mask.id + '-layer-' + index }]) },
        celDurations: direct ? layer.celDurations : splitCelDurationsAt(layer.celDurations, frame, true)
      };
    });
    if (!changed) return s;
    return { layers, undoStack: pushHistory(s.undoStack, makeSnapshot(s)), redoStack: [], isDirty: true };
  });
}
