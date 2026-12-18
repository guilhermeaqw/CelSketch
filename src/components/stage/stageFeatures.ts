import type { DrawingLayer } from '../../types/harmony';
import { getActiveCameraLayer } from '../../utils/cameraUtils';
import { viewportLayer } from '../canvas/infiniteView';
import { getEffectiveCelSourceFrame, getInterpolatedLayerTransform } from '../../utils/layerResolver';

// Scene edits replace the immutable layer array. Pen samples share it.
type Features = {
  camera: DrawingLayer | null;
  adjustments: boolean;
  active?: DrawingLayer;
};
const features = new WeakMap<DrawingLayer[], Features>();
export function stageFeatures(layers: DrawingLayer[]) {
  let result = features.get(layers);
  if (!result) {
    result = { camera: getActiveCameraLayer(layers), adjustments: layers.some(l => !!l.adjustment) };
    features.set(layers, result);
  }
  return result;
}

export function activeBitmapKey(layers: DrawingLayer[], activeId: string, frame: number,
  viewport: DOMMatrix | null, width: number, height: number) {
  const info = stageFeatures(layers);
  if (info.active?.id !== activeId) info.active = layers.find(layer => layer.id === activeId);
  const active = info.active;
  if (active?.type !== 'drawing') return;
  const base = active.id + ':' + (getEffectiveCelSourceFrame(active, frame) || frame) + ':base';
  if (!viewport) return base;
  const transform = getInterpolatedLayerTransform(active, frame);
  return base + viewportLayer(viewport, width, height, transform).key;
}

// Only the isolated lower band can contain a cached adjustment. An effect
// above the active drawing is painted separately on each completed frame.
const firstPost = new WeakMap<DrawingLayer[], number>();
export function postBelowActive(ordered: DrawingLayer[], activeId: string) {
  let first = firstPost.get(ordered);
  if (first === undefined) {
    first = ordered.findIndex(l => l.adjustment && l.postProcess);
    firstPost.set(ordered, first);
  }
  if (first < 0) return false;
  for (let i = ordered.length - 1; i > first; i--) {
    if (ordered[i].id === activeId) return true;
  }
  return false;
}
