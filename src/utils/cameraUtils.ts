import type { CameraKeyframe, DrawingLayer, KeyframeEasing } from '../types/harmony';
import { evaluateCameraEffects } from './cameraEffects.ts';
export { type CameraEffectPresetMeta, CAMERA_EFFECT_PRESETS, evaluateCameraEffects } from './cameraEffects.ts';

export interface ResolvedCamera {
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  easing: KeyframeEasing;
  hasKeyframeAtFrame: boolean;
}

export const DEFAULT_CAMERA: ResolvedCamera = {
  x: 0,
  y: 0,
  zoom: 1,
  rotation: 0,
  easing: 'ease-in-out',
  hasKeyframeAtFrame: false
};

export function applyEasing(t: number, easing: KeyframeEasing = 'ease-in-out'): number {
  const c = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'hold':
      return 0;
    case 'linear':
      return c;
    case 'ease-in':
      return c * c * c;
    case 'ease-out': {
      const inv = 1 - c;
      return 1 - inv * inv * inv;
    }
    case 'ease-in-out':
    default:
      // Smooth cubic ease-in-out (classic cinema camera feel)
      return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
  }
}

export function getActiveCameraLayer(layers: DrawingLayer[]): DrawingLayer | null {
  return layers.find((l) => l.type === 'camera' && l.visible) || null;
}

export function getAnyCameraLayer(layers: DrawingLayer[]): DrawingLayer | null {
  return layers.find((l) => l.type === 'camera') || null;
}

/**
 * Computes interpolated 2D Camera state at a given frame.
 * Uses logarithmic zoom interpolation (like Toon Boom Harmony / After Effects)
 * so zoom-ins and zoom-outs have uniform perceptual speed.
 */
export function getInterpolatedCamera(
  cameraLayer: DrawingLayer | null | undefined,
  frame: number,
  includeEffects = true
): ResolvedCamera {
  if (!cameraLayer || cameraLayer.type !== 'camera') {
    return { ...DEFAULT_CAMERA };
  }

  const withFx = (base: ResolvedCamera): ResolvedCamera => {
    if (!includeEffects || !cameraLayer.cameraEffects || cameraLayer.cameraEffects.length === 0) {
      return base;
    }
    const fx = evaluateCameraEffects(cameraLayer.cameraEffects, frame);
    return {
      ...base,
      x: base.x + fx.dx,
      y: base.y + fx.dy,
      zoom: Math.max(0.2, Math.min(8, base.zoom * fx.zoomMult)),
      rotation: base.rotation + fx.dRot
    };
  };

  const kfs = cameraLayer.cameraKeyframes;
  if (!kfs) return withFx({ ...DEFAULT_CAMERA });
  const keys = Object.keys(kfs)
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  if (keys.length === 0) return withFx({ ...DEFAULT_CAMERA });

  if (kfs[frame]) {
    const k = kfs[frame];
    return withFx({
      x: k.x,
      y: k.y,
      zoom: Math.max(0.2, Math.min(8, k.zoom || 1)),
      rotation: k.rotation || 0,
      easing: k.easing || 'ease-in-out',
      hasKeyframeAtFrame: true
    });
  }

  let prevKey: number | null = null;
  let nextKey: number | null = null;
  for (const k of keys) {
    if (k < frame) prevKey = k;
    else if (k > frame && nextKey === null) {
      nextKey = k;
      break;
    }
  }

  if (prevKey !== null && nextKey !== null) {
    const a = kfs[prevKey];
    const b = kfs[nextKey];
    const easing: KeyframeEasing = a.easing || 'ease-in-out';
    const rawT = (frame - prevKey) / (nextKey - prevKey);
    const t = applyEasing(rawT, easing);
    const z0 = Math.max(0.2, a.zoom || 1);
    const z1 = Math.max(0.2, b.zoom || 1);
    // Logarithmic zoom interpolation for natural cinematic zoom speed
    const zoom = z0 * Math.pow(z1 / z0, t);
    return withFx({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      zoom,
      rotation: a.rotation + (b.rotation - a.rotation) * t,
      easing,
      hasKeyframeAtFrame: false
    });
  }

  const edge = prevKey !== null ? kfs[prevKey] : kfs[nextKey!];
  return withFx({
    x: edge.x,
    y: edge.y,
    zoom: Math.max(0.2, Math.min(8, edge.zoom || 1)),
    rotation: edge.rotation || 0,
    easing: edge.easing || 'ease-in-out',
    hasKeyframeAtFrame: false
  });
}

/**
 * Applies the 2D Camera view transform to a Canvas 2D context (mapping camera viewport -> canvas frame).
 * Note: Moving camera right (+x) shifts artwork left (-x); zooming in (>1) scales artwork up;
 * rotating camera CW (+deg) rotates artwork CCW (-deg).
 */
export function applyCameraTransformToCtx(
  ctx: CanvasRenderingContext2D,
  cam: Pick<CameraKeyframe, 'x' | 'y' | 'zoom' | 'rotation'>,
  canvasWidth: number,
  canvasHeight: number
): void {
  const z = Math.max(0.2, Math.min(8, cam.zoom || 1));
  const rotRad = -((cam.rotation || 0) * Math.PI) / 180;
  ctx.translate(canvasWidth / 2, canvasHeight / 2);
  ctx.scale(z, z);
  ctx.rotate(rotRad);
  ctx.translate(-canvasWidth / 2 - (cam.x || 0), -canvasHeight / 2 - (cam.y || 0));
}

/**
 * Exact inverse of applyCameraTransformToCtx:
 * maps a point in camera-viewed output canvas space back into true artwork canvas space
 * so drawing, erasing, selecting, and transforming work accurately while in Camera View Mode.
 */
export function cameraViewToArtwork(
  x: number,
  y: number,
  cam: Pick<CameraKeyframe, 'x' | 'y' | 'zoom' | 'rotation'>,
  canvasWidth: number,
  canvasHeight: number
): { x: number; y: number } {
  const z = Math.max(0.2, Math.min(8, cam.zoom || 1));
  const sx = (x - canvasWidth / 2) / z;
  const sy = (y - canvasHeight / 2) / z;
  const invRad = ((cam.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(invRad);
  const sin = Math.sin(invRad);
  const rx = sx * cos - sy * sin;
  const ry = sx * sin + sy * cos;
  return {
    x: rx + canvasWidth / 2 + (cam.x || 0),
    y: ry + canvasHeight / 2 + (cam.y || 0)
  };
}

/**
 * Computes the 4 corners (in canvas coordinates) of the 2D Camera framing rectangle.
 */
export function getCameraFrameCorners(
  cam: Pick<CameraKeyframe, 'x' | 'y' | 'zoom' | 'rotation'>,
  canvasWidth: number,
  canvasHeight: number
): { tl: { x: number; y: number }; tr: { x: number; y: number }; br: { x: number; y: number }; bl: { x: number; y: number }; center: { x: number; y: number }; rotHandle: { x: number; y: number } } {
  const z = Math.max(0.2, Math.min(8, cam.zoom || 1));
  const hw = canvasWidth / (2 * z);
  const hh = canvasHeight / (2 * z);
  const cx = canvasWidth / 2 + (cam.x || 0);
  const cy = canvasHeight / 2 + (cam.y || 0);
  const rad = ((cam.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const toWorld = (lx: number, ly: number) => ({
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos
  });

  return {
    tl: toWorld(-hw, -hh),
    tr: toWorld(hw, -hh),
    br: toWorld(hw, hh),
    bl: toWorld(-hw, hh),
    center: { x: cx, y: cy },
    rotHandle: toWorld(0, -hh - Math.max(36, hh * 0.14))
  };
}

/**
 * Samples the camera center trajectory across frames for Motion Path visualization.
 */
export function sampleCameraMotionPath(
  cameraLayer: DrawingLayer,
  maxFrame: number
): Array<{ frame: number; x: number; y: number; isKey: boolean }> {
  const kfs = cameraLayer.cameraKeyframes;
  if (!kfs) return [];
  const keys = Object.keys(kfs)
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  if (keys.length < 2) return [];

  const first = Math.max(1, keys[0]);
  const last = Math.min(maxFrame, keys[keys.length - 1]);
  const pts: Array<{ frame: number; x: number; y: number; isKey: boolean }> = [];
  for (let f = first; f <= last; f++) {
    const cam = getInterpolatedCamera(cameraLayer, f, false);
    pts.push({
      frame: f,
      x: cam.x,
      y: cam.y,
      isKey: Boolean(kfs[f])
    });
  }
  return pts;
}
