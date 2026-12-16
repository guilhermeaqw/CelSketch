import { interpolatePressure, taperedEndPressure } from '../canvas/penPressure';
import type { Point, Stroke } from '../../types/harmony';

export function finishStrokePoints(
  activeDraft: Stroke, endTarget: Point | null, brushSmoothing: number, axisLocked: boolean, usePressure: boolean
) {
  // Smooth Stabilizer tail catch-up on pen-up: if EMA stabilizer lagged behind a fast flick,
  // gently pull the final 3 tapered points toward the actual lift-off cursor so the tip lands where the artist intended!
  const finalPoints = [...activeDraft.points];
  if (
    endTarget &&
    brushSmoothing > 0 &&
    !axisLocked &&
    (activeDraft.tool === 'brush' || activeDraft.tool === 'pencil' || activeDraft.tool === 'eraser') &&
    finalPoints.length >= 2
  ) {
    const lastEmitted = finalPoints[finalPoints.length - 1];
    const lagDist = Math.hypot(endTarget.x - lastEmitted.x, endTarget.y - lastEmitted.y);
    if (lagDist > 1.5 && lagDist < 180) {
      // Pull up to 65% of remaining stabilizer string with smoothly tapering pressure
      const steps = Math.max(2, Math.min(6, Math.ceil((lagDist * 0.65) / 5)));
      const p0 = lastEmitted.pressure ?? 1;
      const pEnd = taperedEndPressure(p0, endTarget.pressure, usePressure);
      for (let s = 1; s <= steps; s++) {
        const frac = (s / steps) * 0.65;
        finalPoints.push({
          x: lastEmitted.x + (endTarget.x - lastEmitted.x) * frac,
          y: lastEmitted.y + (endTarget.y - lastEmitted.y) * frac,
          elapsedMs:
            lastEmitted.elapsedMs === undefined
              ? undefined
              : lastEmitted.elapsedMs +
                ((endTarget.elapsedMs ?? lastEmitted.elapsedMs) - lastEmitted.elapsedMs) * frac,
          pressure: interpolatePressure(p0, pEnd, s / steps)
        });
      }
    }
  }
  return finalPoints;
}
