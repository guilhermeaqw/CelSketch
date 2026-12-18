import type { DrawingLayer, Stroke } from '../types/harmony';

type Row = { layer: DrawingLayer; strokes: Stroke[]; bins: Map<number, Stroke[]> };

// Estimate path work without reading point coordinates. A full-size foreground
// already draws once. Cached backgrounds need no replay at all.
export function costlyReplay(rows: Row[], dirty: Set<number>, tiled: boolean,
                             needsBackground: (key: number) => boolean) {
  let samples = 0, repeated = 0;
  for (const [i, row] of rows.entries()) {
    if (!row.layer.visible || !row.layer.opacity) continue;
    let longest = 0;
    for (const stroke of row.strokes) {
      samples += stroke.points.length;
      longest = Math.max(longest, stroke.points.length);
    }
    if (longest < 512 || (!tiled && !i)) continue;
    for (const [key, bin] of row.bins) {
      if (!dirty.has(key) || (i && !needsBackground(key))) continue;
      for (const stroke of bin) {
        if (stroke.points.length >= 512) repeated += stroke.points.length;
      }
    }
  }
  return repeated >= 8192 && repeated > samples * 2;
}
