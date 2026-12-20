import type { Stroke, SymmetrySettings } from '../types/harmony';
import { createLiveDabState, renderLiveStrokeIncremental, type LiveDabState } from './canvasRenderer';
import { symmetryCopies } from './symmetry';

// Live symmetry stamps original and copies interleaved per frame, while the
// commit appends them sequentially. Same-ink compositing is order-free in
// exact arithmetic but not under per-dab alpha rounding, so the sealed
// buffer is pixel-identical only when no two of the batch footprints
// overlap. Bounds are padded past the widest dab radius (~0.74 * size).
export function symmetryFootprintsDisjoint(
  stroke: Stroke, settings: SymmetrySettings, width: number, height: number
): boolean {
  const pad = stroke.size + 4;
  const boxes = [stroke, ...symmetryCopies(stroke, settings, width, height)].map(s => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of s.points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return minX === Infinity ? null
      : { x: minX - pad, y: minY - pad, right: maxX + pad, bottom: maxY + pad };
  });
  for (let i = 0; i < boxes.length; i++) {
    if (!boxes[i]) return false;
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      if (a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom) return false;
    }
  }
  return true;
}

// Each sector keeps its own tangent, pressure and spacing. Keep the previous
// endpoint to join batches. Until all sectors start, preserve the full prefix
// needed to establish the initial direction even for repeated pen samples.
export function paintSymmetricDabs(
  ctx: CanvasRenderingContext2D, stroke: Stroke, settings: SymmetrySettings,
  width: number, height: number, states: LiveDabState[], finalize = false
) {
  const expected = settings.mode === 'radial' ? settings.sectors - 1 : settings.mode === 'cross' ? 3 : 1;
  let start = 0;
  // On finalize the full committed points go in unsliced: the dab engine
  // trims endpoint hooks itself, and each state already indexes into that
  // trimmed sequence from the held-back live points. Slicing here would
  // shift indices and resurrect the trimmed hook segment.
  if (!finalize && states.length === expected && expected > 0 && states.every(state => state.started)) {
    start = Math.min(...states.map(state => state.lastPtIdx));
  }
  const tail = start ? { ...stroke, points: stroke.points.slice(start) } : stroke;
  symmetryCopies(tail, settings, width, height).forEach((copy, i) => {
    const state = states[i] ??= createLiveDabState();
    state.lastPtIdx -= start;
    try {
      renderLiveStrokeIncremental(ctx, copy, state, false, finalize);
    } finally {
      state.lastPtIdx += start;
    }
  });
}
