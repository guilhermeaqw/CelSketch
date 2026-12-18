import { resolveEffectiveStrokes, useHarmonyStore } from './useHarmonyStore';

export function colorLine(layerId: string) {
  const state = useHarmonyStore.getState();
  const layer = state.layers.find(item => item.id === layerId);
  if (layerId !== state.activeLayerId || layer?.type !== 'drawing' || layer.locked || layer.adjustment) return;
  const strokes = resolveEffectiveStrokes(layer, state.currentFrame);
  if (!strokes.some(s => !s.alphaLock && s.tool !== 'eraser' && s.tool !== 'erase_poly')) return;

  // A locked fill uses source-atop. addStroke also materializes held cels and records undo.
  const margin = state.infiniteCanvas ? 10000 : 0;
  const right = state.canvasWidth + margin;
  const bottom = state.canvasHeight + margin;
  state.addStroke({
    id: crypto.randomUUID(),
    tool: 'fill',
    alphaLock: true,
    artLayer: state.activeArtLayer,
    swatchId: state.activeSwatchId,
    color: state.activeColor,
    opacity: 1,
    size: 1,
    smoothing: 0,
    points: [
      { x: -margin, y: -margin }, { x: right, y: -margin },
      { x: right, y: bottom }, { x: -margin, y: bottom }
    ]
  });
}
