import type { DrawingLayer, Stroke } from '../types/harmony';
type Row = { layer: DrawingLayer; bins: Map<number, Stroke[]> };

export function overlapsTranslucentTop(rows: Row[]) {
  const top = rows[0];
  if (!top || !top.layer.visible || !top.layer.opacity || top.layer.opacity === 1) return false;
  for (let i=1; i<rows.length; i++) {
    if (!rows[i].layer.visible || !rows[i].layer.opacity) continue;
    for (const key of rows[i].bins.keys()) if (top.bins.has(key)) return true;
  }
  return false;
}

// Cropped draws can round differently with two translucent layers over a third.
export function needsNativeBlend(rows: Row[], count: number) {
  if (rows.length < 3) return false;
  let paintedRows = 0, translucentRows = 0;
  for (const { layer, bins } of rows) {
    if (!layer.visible || !layer.opacity || !bins.size) continue;
    paintedRows++;
    if (layer.opacity < 1) translucentRows++;
  }
  if (paintedRows < 3 || translucentRows < 2) return false;
  const painted = new Uint8Array(count), blends = new Uint8Array(count);
  let budget = 4096; // Beyond this many layer/tile pairs keep native composition.
  for (const { layer, bins } of rows) {
    if (!layer.visible || !layer.opacity) continue;
    for (const key of bins.keys()) {
      if (--budget < 0) return true;
      if (painted[key] < 3) painted[key]++;
      if (layer.opacity < 1 && blends[key] < 2) blends[key]++;
      if (painted[key] === 3 && blends[key] === 2) return true;
    }
  }
  return false;
}
