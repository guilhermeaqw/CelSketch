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
    (effects.blur ?? 0) === 0 && (effects.glow ?? 0) === 0 && !effects.dropShadow && !effects.outline?.enabled &&
    (effects.curveMid ?? 128) === 128 && !effects.curvePoints?.length
  );
}

export function strokeBounds(stroke: Stroke): { x: number; y: number; width: number; height: number } | null {
  const pen = stroke.tool === 'brush' && (stroke.preset === 'sai_pen' || stroke.preset === 'fio_ink' || stroke.preset === 'node_kuro');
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
const ribbonPresets = new Set(['sai_pen', 'sai_inkpen', 'node_sumi', 'fio_ink', 'node_kuro']);
export function liveBounds(stroke: Stroke) {
  // Every ribbon preset has the same capsule footprint for live restoration,
  // whichever tool carries it.
  if ((stroke.tool === 'brush' || stroke.tool === 'pencil' || stroke.tool === 'eraser') &&
      stroke.preset && ribbonPresets.has(stroke.preset))
    // Alpha lock can only remove pixels from the screen footprint.
    return strokeBounds({ ...stroke, tool: 'brush', preset: 'sai_pen', alphaLock:false });
  return strokeBounds(stroke);
}

// Kill switch for the append-only live ribbon painter. When off, ribbon
// strokes fall back to the full redraw path in the layer painter.
export const RIBBON_APPEND_ENABLED = true;

/**
 * True when the live stroke is a variable-width ribbon whose shape can be
 * kept on a scratch surface and extended segment by segment: G-Pen, ink,
 * sumi, kuro and the round eraser. Dab, stamp, smudge and shape strokes
 * keep their existing paths, as do selection-clipped strokes.
 */
export function canAppendRibbon(stroke: Stroke): boolean {
  if (!RIBBON_APPEND_ENABLED) return false;
  if (stroke.tool !== 'brush' && stroke.tool !== 'pencil' && stroke.tool !== 'eraser') return false;
  // paintBrush defaults a missing preset to the G-Pen ribbon.
  if (stroke.preset && !ribbonPresets.has(stroke.preset)) return false;
  // Without smooth edges capsules are filled one by one and overlap alpha
  // accumulates; the scratch union would change that look.
  if (!stroke.smoothEdges) return false;
  if (stroke.pressureMapping?.stamp || stroke.mirroredStampWidth !== undefined) return false;
  if (stroke.clipPolys?.length || stroke.clipInverted || stroke.extraPolys?.length) return false;
  if (!Number.isFinite(stroke.size) || stroke.size <= 0) return false;
  if (!Number.isFinite(stroke.opacity)) return false;
  const minRatio = stroke.minSizeRatio ?? 0.05;
  if (!(minRatio >= 0 && minRatio <= 1)) return false;
  return !!stroke.points?.length;
}

/** Bounds of points[from..] expanded by the nib radius, for segment restores. */
export function pointsBounds(
  points: { x: number; y: number }[], from: number, size: number
): { x: number; y: number; width: number; height: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = Math.max(0, from); i < points.length; i++) {
    const point = points[i];
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  if (minX === Infinity) return null;
  const pad = Math.max(0.4, size / 2) + 3;
  const x = Math.floor(minX - pad);
  const y = Math.floor(minY - pad);
  return { x, y, width: Math.ceil(maxX + pad) - x, height: Math.ceil(maxY + pad) - y };
}

// Selection can only shrink an eraser's coverage. Use this for geometry
// checks only. Compositing must keep the original polygons and inversion.
export function eraserFootprint(stroke:Stroke) {
  return stroke.tool==='eraser' && stroke.clipPolys?.length
    ? {...stroke,clipPolys:undefined,clipInverted:false} : stroke;
}
