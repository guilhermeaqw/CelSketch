import type { Stroke } from '../types/harmony';
import type { LiveDabState } from './dabSpacing';
import { traceSelectionPath } from './selectionUtils';
import { renderIncrementalDabsWithState } from './incrementalDabs';

export { renderIncrementalDabsWithState };

export { canRenderLiveIncremental } from './dabEligibility';

/**
 * True if this incremental dab brush needs a scratch buffer at alpha=1 composited once at stroke.opacity
 * (non-compounding brushes like Line.sut and Binary Pen when opacity < 1).
 */
export function liveIncrementalUsesScratch(stroke: Stroke): boolean {
  const p = stroke.preset || 'sai_pen';
  // Erasers included: the committed dab render composites its scratch once
  // at stroke.opacity with destination-out, so the live path must too
  // instead of compounding destination-out per dab.
  return (p === 'csp_line' || p === 'sai_binary') && stroke.opacity < 0.99;
}

/**
 * O(1) incremental live stroke renderer for dab-stamped brushes.
 * Uses the exact same stepDabsIncremental + renderIncrementalDabsWithState engine as renderStroke(),
 * guaranteeing 100% pixel-identical shape & opacity when releasing the mouse/pen!
 */
export function renderLiveStrokeIncremental(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  state: LiveDabState,
  isScratchAlphaOne: boolean,
  finalize = false,
  trimmed = false
): void {
  if (stroke.points.length === 0) return;
  ctx.save();
  try {
    if (stroke.clipPolys && stroke.clipPolys.length > 0) {
      const cw = ctx.canvas?.width || 10000;
      const ch = ctx.canvas?.height || 10000;
      traceSelectionPath(ctx, stroke.clipPolys, Boolean(stroke.clipInverted), cw, ch);
      ctx.clip('evenodd');
    }
    const tipColor = stroke.tool === 'eraser' ? '#000000' : stroke.color;
    ctx.globalCompositeOperation = isScratchAlphaOne
      ? 'source-over'
      : stroke.tool === 'eraser'
      ? 'destination-out'
      : stroke.alphaLock
      ? 'source-atop'
      : 'source-over';
    ctx.fillStyle = tipColor;
    ctx.strokeStyle = tipColor;
    renderIncrementalDabsWithState(ctx, stroke, state, tipColor, stroke.opacity, isScratchAlphaOne, finalize, trimmed);
  } finally {
    ctx.restore();
  }
}
