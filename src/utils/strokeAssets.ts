import type { Stroke } from '../types/harmony';

// Cel arrays are immutable. Inspect them only on an image epoch change.
// Unknown tools, image stamps and SUT tips retain normal invalidation.
const independent = new WeakMap<Stroke[], boolean>();
export function independentOfImages(strokes: Stroke[]) {
  const prior = independent.get(strokes);
  if (prior !== undefined) return prior;
  const safe = strokes.every(s =>
    (s.tool === 'brush' || s.tool === 'pencil' || s.tool === 'eraser') &&
    !s.imageDataUrl && !s.pressureMapping?.stamp &&
    s.preset !== 'csp_line' && s.preset !== 'csp_sketch');
  independent.set(strokes, safe);
  return safe;
}
