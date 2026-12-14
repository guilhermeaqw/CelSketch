import type { DrawingLayer } from '../../types/harmony';
import { indexFrames, lowerBound } from '../../utils/frameIndex';

type ExposureLayer = Pick<DrawingLayer, 'frames' | 'celDurations' | 'holdFrames'>;

export function visibleCelBlocks(layer: ExposureLayer, visStart: number, visEnd: number, totalFrames: number) {
  // Include the preceding cel so a hold can cross the left edge of the viewport.
  const { starts } = indexFrames(layer.frames);
  const firstCel = Math.max(0, lowerBound(starts, visStart) - 1);
  const celBlocks = starts.slice(firstCel, lowerBound(starts, visEnd + 1)).map((start, offset) => {
    const next = starts[firstCel + offset + 1] ?? totalFrames + 1;
    const dur = Math.max(1, Math.min(layer.celDurations?.[start] || 1, next - start, totalFrames - start + 1));
    return { start, dur, hasStrokes: layer.frames[start].length > 0 };
  });
  return celBlocks;
}

// Scan the contiguous viewport once, without allocating an intermediate array per row.
export function mapExposureCells<T>(
  layer: ExposureLayer,
  visibleFrames: readonly number[],
  celBlocks: ReturnType<typeof visibleCelBlocks>,
  render: (frame: number, held: boolean) => T
): T[] {
  let holdUntil = 0;
  let heldByFlag = false;
  const previous = celBlocks[0];
  if (previous?.hasStrokes && previous.start < visibleFrames[0]) {
    holdUntil = previous.start + previous.dur - 1;
    heldByFlag = Boolean(layer.holdFrames);
  }
  return visibleFrames.map((f) => {
    const hasDirectDrawing = (layer.frames[f]?.length || 0) > 0;
    const isExplicitBlank = !hasDirectDrawing && layer.frames[f] !== undefined;
    if (hasDirectDrawing) {
      const dur = layer.celDurations?.[f] || 1;
      holdUntil = dur > 1 ? f + dur - 1 : 0;
      heldByFlag = Boolean(layer.holdFrames);
    } else if (isExplicitBlank) {
      holdUntil = 0;
      heldByFlag = false;
    }
    const hasHeldDrawing = !hasDirectDrawing && !isExplicitBlank && (f <= holdUntil || heldByFlag);
    return render(f, hasHeldDrawing);
  });
}
