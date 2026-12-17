import type { DrawingLayer, Stroke } from '../types/harmony';

export function supportsLayer(layer: DrawingLayer): boolean {
  if (
    layer.type !== 'drawing' || layer.adjustment || layer.parentId || layer.solo ||
    layer.clippingMask || layer.maskLayerId || layer.alphaLock ||
    (layer.blendMode !== undefined && layer.blendMode !== 'source-over') ||
    (layer.keyframes && Object.keys(layer.keyframes).length) ||
    (layer.cameraKeyframes && Object.keys(layer.cameraKeyframes).length) ||
    layer.cameraEffects?.length
  ) return false;

  // New drawing layers can carry the default, neutral effects object.
  const effects = layer.effects;
  return !effects || (
    (effects.blur ?? 0) === 0 && (effects.glow ?? 0) === 0 && !effects.dropShadow &&
    (effects.curveMid ?? 128) === 128 && !effects.curvePoints?.length
  );
}

export function strokeBounds(stroke: Stroke): { x: number; y: number; width: number; height: number } | null {
  const pen = stroke.tool === 'brush' && (stroke.preset === 'sai_pen' || stroke.preset === 'node_kuro');
  const eraser = stroke.tool === 'eraser' && stroke.preset === undefined;
  if (!pen && !eraser) return null;

  const mapping = stroke.pressureMapping;
  if (
    mapping?.stamp || mapping?.shapeCode || stroke.mirroredStampWidth !== undefined ||
    stroke.clipPolys?.length || stroke.clipInverted || stroke.extraPolys?.length || stroke.alphaLock ||
    !Number.isFinite(stroke.size) || stroke.size <= 0 || !stroke.points?.length
  ) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of stroke.points) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    // Legacy mouse samples omit pressure. The ribbon renderer defaults to 1.
    const pressure = point.pressure === undefined ? 1 : point.pressure;
    if (!Number.isFinite(pressure) || pressure < 0 || pressure > 1) return null;
    if (point.elapsedMs !== undefined && !Number.isFinite(point.elapsedMs)) return null;
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }

  // Quadratic smoothing stays inside the sample hull. Cover full pressure,
  // the minimum nib radius and antialiasing before rounding outwards.
  const radius = Math.max(0.4, stroke.size / 2);
  const pad = Math.max(radius, Math.fround(radius)) + 1;
  const x = Math.floor(minX - pad);
  const y = Math.floor(minY - pad);
  const right = Math.ceil(maxX + pad);
  const bottom = Math.ceil(maxY + pad);
  const width = right - x;
  const height = bottom - y;
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) ||
      !Number.isSafeInteger(right) || !Number.isSafeInteger(bottom) ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height)) return null;
  return { x, y, width, height };
}

// Round erasers have the same footprint for live restoration. Do not widen
// the set of presets accepted by the offline tile compositor.
export function liveBounds(stroke: Stroke) {
  if (stroke.tool === 'eraser' && stroke.preset === 'sai_pen')
    return strokeBounds({ ...stroke, preset: undefined });
  return strokeBounds(stroke);
}
