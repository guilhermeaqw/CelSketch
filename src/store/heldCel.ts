import { transferStrokeBlocks } from '../utils/strokeBlocks.ts';
import { rememberAppendedPixels } from '../utils/celIdentity.ts';
import type { Stroke } from '../types/harmony';
import { appendHistoryStrokes, registerMaterializedStrokes } from './historyBudget.ts';

// Committed geometry is immutable. Copy editable headers and give each
// new cel independent IDs, without walking points or embedded stamp frames.
const origins = new WeakMap<Stroke[], WeakRef<Stroke[]>>();
export function materializeHeld(strokes: Stroke[]) {
  const id = 'st-mat-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const copy = strokes.map((stroke, i) => ({ ...stroke, id: id + '-' + i }));
  if (copy.length) {
    origins.set(copy, new WeakRef(strokes));
    registerMaterializedStrokes(copy, strokes);
  }
  return copy;
}

// Only a direct append to a new held cel may borrow its exact raster prefix.
// An edit, undo, or collected source always permits the ordinary replay.
export function appendCel(base: Stroke[], added: Stroke[]) {
  const result = appendHistoryStrokes(base, added);
  rememberAppendedPixels(base,result);
  transferStrokeBlocks(base,result);
  const origin = origins.get(base);
  if (origin) origins.set(result, origin);
  return result;
}

export function heldOrigin(strokes: Stroke[]) {
  return origins.get(strokes)?.deref();
}
