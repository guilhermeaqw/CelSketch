import type { Stroke } from '../types/harmony';
import type { LiveDabState } from './dabSpacing';
import { traceSelectionPath } from './selectionUtils';
import { renderIncrementalDabsWithState } from './incrementalDabs';

export { renderIncrementalDabsWithState };

/**
 * Returns true if this stroke uses O(1) stateful incremental dab stamping (100% pixel-identical live & committed!).
 */
export function canRenderLiveIncremental(stroke: Stroke): boolean {
  if(stroke.pressureMapping?.stamp)return false;
  if (stroke.tool !== 'brush' && stroke.tool !== 'pencil') return false;
  const p = stroke.preset || 'sai_pen';
  return (
    p === 'node_trama' || p === 'node_mina' ||
    p === 'csp_line' ||
    p === 'sai_airbrush' ||
    p === 'sai_water' ||
    p === 'sai_brush' ||
    p === 'sai_marker' ||
    p === 'sai_binary' ||
    p === 'sketch_graphite' ||
    p === 'sai_pencil'
  );
}

/**
 * True if this incremental dab brush needs a scratch buffer at alpha=1 composited once at stroke.opacity
 * (non-compounding brushes like Line.sut and Binary Pen when opacity < 1).
 */
export function liveIncrementalUsesScratch(stroke: Stroke): boolean {
  const p = stroke.preset || 'sai_pen';
  return (p === 'csp_line' || p === 'sai_binary') && stroke.opacity < 0.99 && stroke.tool !== 'eraser';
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
  isScratchAlphaOne: boolean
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
      : stroke.alphaLock
      ? 'source-atop'
      : 'source-over';
    ctx.fillStyle = tipColor;
    ctx.strokeStyle = tipColor;
    renderIncrementalDabsWithState(ctx, stroke, state, tipColor, stroke.opacity, isScratchAlphaOne);
  } finally {
    ctx.restore();
  }
}
