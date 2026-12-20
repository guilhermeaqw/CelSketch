// Grow a 0/1 mask by `passes` 4-connected steps, in place.
//
// The copy-per-pass version allocated and copied the whole canvas mask on
// every pass, even when the region (and its ex* bounds) covered a small
// corner of a large canvas. Here frontier pixels alternate labels 1/2 and
// processed pixels become 3, so one buffer serves every pass; only the
// expanded bounds are normalized back to 0/1 at the end.
//
// Semantics match the copy version exactly, including its scan window:
// sources are only read from x in [1, width-2], y in [1, height-2]
// intersected with the ex* bounds, so border pixels receive color but
// never propagate it. `canEnter` (when given) gates each new pixel.
export function expandMaskInPlace(
  mask: Uint8Array,
  width: number,
  height: number,
  passes: number,
  exMinX: number,
  exMinY: number,
  exMaxX: number,
  exMaxY: number,
  canEnter?: (idx: number) => boolean
): Uint8Array {
  if (passes <= 0) return mask;
  const yStart = Math.max(1, exMinY);
  const yEnd = Math.min(height - 2, exMaxY);
  const xStart = Math.max(1, exMinX);
  const xEnd = Math.min(width - 2, exMaxX);
  for (let pass = 0; pass < passes; pass++) {
    const current = 1 + (pass & 1);
    const next = 3 - current;
    let added = 0;
    for (let y = yStart; y <= yEnd; y++) {
      const row = y * width;
      for (let i = row + xStart; i <= row + xEnd; i++) {
        if (mask[i] !== current) continue;
        mask[i] = 3;
        if (!mask[i - 1] && (!canEnter || canEnter(i - 1))) { mask[i - 1] = next; added++; }
        if (!mask[i + 1] && (!canEnter || canEnter(i + 1))) { mask[i + 1] = next; added++; }
        if (!mask[i - width] && (!canEnter || canEnter(i - width))) { mask[i - width] = next; added++; }
        if (!mask[i + width] && (!canEnter || canEnter(i + width))) { mask[i + width] = next; added++; }
      }
    }
    if (!added) break;
  }
  // Writes land at most one pixel outside the ex* bounds.
  const ny0 = Math.max(0, exMinY - 1);
  const ny1 = Math.min(height - 1, exMaxY + 1);
  const nx0 = Math.max(0, exMinX - 1);
  const nx1 = Math.min(width - 1, exMaxX + 1);
  for (let y = ny0; y <= ny1; y++) {
    const row = y * width;
    for (let x = nx0; x <= nx1; x++) {
      if (mask[row + x]) mask[row + x] = 1;
    }
  }
  return mask;
}
