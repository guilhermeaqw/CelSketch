import type { Stroke, SymmetrySettings } from '../types/harmony';
import { createLiveDabState, renderLiveStrokeIncremental, type LiveDabState } from './canvasRenderer';
import { symmetryCopies } from './symmetry';

// Each sector keeps its own tangent, pressure and spacing. Keep the previous
// endpoint to join batches. Until all sectors start, preserve the full prefix
// needed to establish the initial direction even for repeated pen samples.
export function paintSymmetricDabs(
  ctx: CanvasRenderingContext2D, stroke: Stroke, settings: SymmetrySettings,
  width: number, height: number, states: LiveDabState[]
) {
  const expected = settings.mode === 'radial' ? settings.sectors - 1 : settings.mode === 'cross' ? 3 : 1;
  let start = 0;
  if (states.length === expected && expected > 0 && states.every(state => state.started)) {
    start = Math.min(...states.map(state => state.lastPtIdx));
  }
  const tail = start ? { ...stroke, points: stroke.points.slice(start) } : stroke;
  symmetryCopies(tail, settings, width, height).forEach((copy, i) => {
    const state = states[i] ??= createLiveDabState();
    state.lastPtIdx -= start;
    try {
      renderLiveStrokeIncremental(ctx, copy, state, false);
    } finally {
      state.lastPtIdx += start;
    }
  });
}
