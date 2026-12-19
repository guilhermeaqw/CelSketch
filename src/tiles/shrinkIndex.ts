import type { Stroke } from '../types/harmony';
import type { TileGrid } from './grid';
import { strokeBounds } from './eligibility';

type Index = { strokes: Stroke[]; bins: Map<number, Stroke[]>; references: number };

// Undo back to a shared prefix. Leave the published index untouched until
// the entire projection succeeds, including any subsequent layers.
export function shrinkIndex(old: Index, strokes: Stroke[], grid: TileGrid): Index | undefined {
  const end = old.strokes.length;
  if (end <= strokes.length || end - strokes.length > strokes.length ||
      !strokes.every((stroke, i) => stroke === old.strokes[i])) return;
  const removed = new Map<number, number>();
  let references = old.references;
  for (let i = end - 1; i >= strokes.length; i--) {
    const stroke = old.strokes[i];
    const box = strokeBounds(stroke);
    if (!box) return;
    for (const key of grid.keys(box)) {
      const bin = old.bins.get(key);
      const count = removed.get(key) ?? 0;
      if (!bin || bin[bin.length - count - 1] !== stroke) return;
      removed.set(key, count + 1);
      references--;
    }
  }
  const bins = new Map(old.bins);
  for (const [key, count] of removed) {
    const bin = old.bins.get(key)!;
    if (bin.length === count) bins.delete(key);
    else bins.set(key, bin.slice(0, -count));
  }
  return { strokes, bins, references };
}
