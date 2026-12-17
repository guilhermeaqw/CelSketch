import type { Stroke } from '../../types/harmony';
import { committedBounds } from './infiniteView';

// Test the transformed bounds against the entire probe, including edge
// antialiasing. Unknown footprints always take the exact replay path.
export function touchesProbe(stroke: Stroke, m: DOMMatrix, scale: number): boolean {
  if (!stroke.points.length || stroke.pressureMapping?.stamp || stroke.shapeRotationRad ||
      stroke.extraPolys?.length || stroke.mirroredStampWidth !== undefined) return true;
  switch (stroke.tool) {
    case 'brush': case 'pencil': case 'eraser': case 'line': break;
    default: return true;
  }
  const { x, y, rx, ry, long } = committedBounds(stroke);
  if (long) return true;
  const pad = 32 + scale * stroke.size * 4;
  const cx = m.a*x + m.c*y + m.e;
  const cy = m.b*x + m.d*y + m.f;
  const ex = Math.abs(m.a)*rx + Math.abs(m.c)*ry + pad;
  const ey = Math.abs(m.b)*rx + Math.abs(m.d)*ry + pad;
  return !(cx + ex < 0 || cy + ey < 0 || cx - ex > 7 || cy - ey > 7);
}
