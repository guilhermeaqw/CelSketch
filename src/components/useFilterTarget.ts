import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { applySelectionFilter } from './applySelectionFilter';
import { filterTargetIds } from '../store/filterTargets';

export function useFilterTarget(allFrames: boolean) {
  const {
    layers,
    activeLayerId,
    selectedLayerIds,
    currentFrame,
    canvasWidth,
    canvasHeight,
    activeSelectionPoly,
    activeSelectionPolys,
    activeSelectionInverted,
    addStrokesBatch
  } = useHarmonyStore(
    useShallow(s => ({
      layers: s.layers,
      activeLayerId: s.activeLayerId,
      selectedLayerIds: s.selectedLayerIds,
      currentFrame: s.currentFrame,
      canvasWidth: s.canvasWidth,
      canvasHeight: s.canvasHeight,
      activeSelectionPoly: s.activeSelectionPoly,
      activeSelectionPolys: s.activeSelectionPolys,
      activeSelectionInverted: s.activeSelectionInverted,
      addStrokesBatch: s.addStrokesBatch
    }))
  );

  const activeLayer = layers.find(layer => layer.id === activeLayerId);
  const targetCount = filterTargetIds(layers, activeLayerId, selectedLayerIds).size;
  const hasSelection = Boolean(activeSelectionPoly && activeSelectionPoly.length >= 3 && !allFrames);
  const applySelection = useCallback((
    prefix: Parameters<typeof applySelectionFilter>[1],
    filter: Parameters<typeof applySelectionFilter>[2]
  ) => {
    if (!hasSelection || !activeSelectionPoly || !activeLayer) return;
    applySelectionFilter({
      activeLayer, currentFrame, canvasWidth, canvasHeight, activeSelectionPoly,
      activeSelectionPolys, activeSelectionInverted, addStrokesBatch
    }, prefix, filter);
  }, [
    hasSelection, activeLayer, currentFrame, canvasWidth, canvasHeight,
    activeSelectionPoly, activeSelectionPolys, activeSelectionInverted, addStrokesBatch
  ]);

  return { activeLayer, targetCount, currentFrame, hasSelection, activeSelectionInverted, applySelection };
}
