import type { DrawingLayer } from '../../types/harmony';
import { getEffectiveCelSourceFrame, indexFrames, lowerBound } from '../../utils/frameIndex';

// Only distinct drawn cels contribute. A held exposure is the current cel,
// even when its source is several frames earlier.
export function onionFrames(layer: DrawingLayer, frame: number, previous: number, following: number) {
  const { drawn } = indexFrames(layer.frames);
  const source = getEffectiveCelSourceFrame(layer, frame) || frame;
  const pos = lowerBound(drawn, source);
  const next = drawn[pos] === source ? pos + 1 : pos;
  return {
    prevSlice: drawn.slice(Math.max(0, pos - previous), pos),
    nextSlice: drawn.slice(next, next + following)
  };
}
