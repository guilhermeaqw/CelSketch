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

// Layer ink starts transparent. Paper, masks and other layers are composed later.
// Mixing an empty cel cannot introduce pigment, but reading it back stalls the GPU.
const blankMixes = new WeakMap<Stroke[],boolean>();
export function onlyMixesTransparency(strokes:Stroke[]) {
  const known=blankMixes.get(strokes);
  if (known!==undefined) return known;
  const blank=strokes.length>0 && strokes.every(s=>
    (s.tool==='brush'||s.tool==='pencil') && !s.pressureMapping?.stamp && !s.imageDataUrl &&
    (s.preset==='blur_smudge'||s.preset==='blur_drag'||s.preset==='smudge:pigment'||s.preset==='blur_soft'));
  blankMixes.set(strokes,blank);
  return blank;
}
