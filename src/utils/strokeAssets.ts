import type { Stroke } from '../types/harmony';

// Cel arrays are immutable. Inspect them only on an image epoch change.
// Legacy marks without a tool draw nothing. Vector shapes, fills and gradients
// have no decoded source unless a stamp or textured tip is present.
const intrinsic = new Set(['brush','pencil','eraser','line','rectangle','ellipse',
  'polygon','star','curve','arrow','gradient','fill','erase_poly']);
const independent = new WeakMap<Stroke[], boolean>();
export function independentOfImages(strokes: Stroke[]) {
  const prior = independent.get(strokes);
  if (prior !== undefined) return prior;
  const safe = strokes.every(s =>
    (s.tool == null || intrinsic.has(s.tool)) &&
    !s.imageDataUrl && !s.pressureMapping?.stamp &&
    s.preset !== 'csp_line' && s.preset !== 'csp_sketch');
  independent.set(strokes, safe);
  return safe;
}
