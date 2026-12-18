import { softwarePostActive } from '../../utils/webglPostProcess';
import type { DrawingLayer } from '../../types/harmony';
import { getActiveCameraLayer } from '../../utils/cameraUtils';
import { viewportLayer } from '../canvas/infiniteView';
import { getEffectiveCelSourceFrame, getInterpolatedLayerTransform } from '../../utils/layerResolver';

// Scene edits replace the immutable layer array. Pen samples share it.
type Features = {
  camera: DrawingLayer | null;
  adjustments: boolean;
  localVignette?: boolean;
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

// Only the direct source-atop path respects the document clip. Global GPU
// passes and adjustments with masks or blended output still need a full pass.
export function canClipPost(layers: DrawingLayer[]) {
  const info = stageFeatures(layers);
  if (!info.adjustments) return true;
  if (!softwarePostActive()) return false;
  return info.localVignette ??= layers.every(layer => {
    if (!layer.adjustment) return true;
    const p = layer.postProcess;
    const e = layer.effects;
    return !!p?.enabled && p.vignette > 0 && !p.motionBlur && !p.chromaticAberration &&
      !p.bloomIntensity && !p.filmGrain && !layer.clippingMask && !layer.maskLayerId &&
      !layer.parentId && layer.opacity === 1 && !Object.keys(layer.keyframes ?? {}).length &&
      !e?.blur && (e?.curveMid ?? 128) === 128 && !e?.curvePoints?.length;
  });
}
