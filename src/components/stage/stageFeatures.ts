import { independentOfImages } from '../../utils/strokeAssets';
import { getEffectiveFrameStrokes } from '../../utils/frameIndex';
import { softwarePostActive } from '../../utils/webglPostProcess';
import { hasActivePostProcess } from '../../utils/postProcessUtils';
import type { DrawingLayer } from '../../types/harmony';
import { getActiveCameraLayer } from '../../utils/cameraUtils';
import { viewportLayer } from '../canvas/infiniteView';
import { getEffectiveCelSourceFrame, getInterpolatedLayerTransform } from '../../utils/layerResolver';

// Scene edits replace the immutable layer array. Pen samples share it.
type Features = {
  camera: DrawingLayer | null;
  // A visible adjustment layer exists. Even a disabled one isolates the
  // stack from the paper (blend modes stop at the stack), so composition
  // decisions key off this, not off whether the adjustment changes pixels.
  // An invisible adjustment is skipped by every painter, so it counts as
  // no adjustment at all.
  adjustments: boolean;
  // A visible adjustment that can actually change pixels: enabled post
  // with a non-zero term, or a tonal/blur effect. Mirrors the early
  // return in applyAdjustment. A disabled adjustment must not veto the
  // local pen-up clip; only this may.
  activeAdjustments: boolean;
  localVignette?: boolean;
  active?: DrawingLayer;
  staticInk?: { id: string; frame: number; safe: boolean };
};
const features = new WeakMap<DrawingLayer[], Features>();

function adjustmentChangesPixels(layer: DrawingLayer) {
  if (!layer.adjustment || !layer.visible) return false;
  const e = layer.effects;
  const tonal = e && (e.filter || e.glow || e.dropShadow || e.outline?.enabled || e.blur || (e.curveMid ?? 128) !== 128 || e.curvePoints?.length);
  return !!tonal || hasActivePostProcess(layer.postProcess);
}

export function stageFeatures(layers: DrawingLayer[]) {
  let result = features.get(layers);
  if (!result) {
    result = {
      camera: getActiveCameraLayer(layers),
      adjustments: layers.some(l => !!l.adjustment && l.visible),
      activeAdjustments: layers.some(adjustmentChangesPixels)
    };
    features.set(layers, result);
  }
  return result;
}

// Image decodes still invalidate the live cel. Static bands of pure ink
// cannot depend on them. Never drop the epoch across a clipping/mask boundary.
export function bandImageTick(layers: DrawingLayer[], id: string, frame: number, tick: number) {
  const info = stageFeatures(layers);
  let entry = info.staticInk;
  if (!entry || entry.id !== id || entry.frame !== frame) {
    const safe = layers.every(layer => layer.type === 'drawing' && !layer.maskLayerId &&
      !layer.clippingMask && !layer.adjustment && !layer.effects &&
      (layer.id === id || independentOfImages(getEffectiveFrameStrokes(layer, frame))));
    entry = info.staticInk = { id, frame, safe };
  }
  return entry.safe ? null : tick;
}

// Pen-up locality veto: true only when an adjustment pass would repaint
// pixels the local clip cannot reproduce. Disabled or invisible
// adjustments are no-ops in applyAdjustment and never veto.
export function hasActiveAdjustment(layers: DrawingLayer[]) {
  return stageFeatures(layers).activeAdjustments;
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
  // No adjustment can change a pixel (none, invisible, or disabled):
  // nothing to defer or reproject, so the clip is always safe.
  if (!info.activeAdjustments) return true;
  if (!softwarePostActive()) return false;
  return info.localVignette ??= layers.every(layer => {
    if (!adjustmentChangesPixels(layer)) return true;
    const p = layer.postProcess;
    const e = layer.effects;
    return !!p?.enabled && p.vignette > 0 && !p.creativeStyle && !p.glitchShift && !p.focusBlur && !p.motionBlur && !p.chromaticAberration &&
      !p.bloomIntensity && !p.filmGrain && !layer.clippingMask && !layer.maskLayerId &&
      !layer.parentId && layer.opacity === 1 && !Object.keys(layer.keyframes ?? {}).length &&
      !e?.blur && (e?.curveMid ?? 128) === 128 && !e?.curvePoints?.length;
  });
}
