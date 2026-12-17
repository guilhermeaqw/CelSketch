import type { Stroke } from '../types/harmony';

// Only the calling job owns this scratch surface until composition or cancellation.
export function* rasterPreviewLayer(
  ctx: CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  paint: (ctx: CanvasRenderingContext2D, stroke: Stroke) => void,
  deadline: number
) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = 0; i < strokes.length; i++) {
    paint(ctx, strokes[i]);
    if (i + 1 < strokes.length && performance.now() >= deadline) {
      yield;
      deadline = performance.now() + 3;
    }
  }
  return deadline;
}
