import type { Point } from '../types/harmony';

// Release the already-processed prefix of a live draft stroke.
//
// A long stroke keeps every point object in the draft array until pen-up,
// so each live frame scans (and the GC retains) the whole gesture even
// though only the tip still changes. Once the painter has rasterized a
// prefix into its checkpoint and that prefix is behind the mutable tail
// (the stabilizer and the shift-line preview only rewrite recent points),
// the prefix is immutable: it can leave the live array.
//
// This store compacts sealed points into Float64Array chunks (x, y,
// pressure, elapsedMs; NaN restores an absent optional field) and splices
// them out of the live array, keeping the last sealed point as an anchor
// so the next live segment still joins the checkpoint without a gap. At
// pen-up, materialize() rebuilds the exact original point list, so the
// committed stroke, its visual result and its single undo entry are
// unchanged. Nothing here touches the store or history during the stroke.
//
// Caller contract:
// - points is the append-only live array; renderedCount is how many of its
//   points the painter has already rasterized into a checkpoint that stays
//   on screen for the rest of the gesture.
// - After release() returns n > 0, the live array shrank by n - 1 (anchor
//   kept); rendered counters must drop by the same amount, and bounds or
//   dirty rects must come from the checkpoint/chain, not the live array.
// - materialize(livePoints) replaces the draft points before commit;
//   reset() on stroke end, abort, or draft identity change.

const STRIDE = 4; // x, y, pressure, elapsedMs

export class SealedDraft {
  private chunks: Float64Array[] = [];
  private sealed = 0;
  private anchor: Point | null = null;
  private readonly chunkPoints: number;
  private readonly mutableTail: number;

  constructor(chunkPoints = 1024, mutableTail = 128) {
    if (!Number.isSafeInteger(chunkPoints) || chunkPoints < 8) {
      throw new RangeError('chunkPoints must be an integer >= 8');
    }
    if (!Number.isSafeInteger(mutableTail) || mutableTail < 0) {
      throw new RangeError('mutableTail must be a nonnegative integer');
    }
    this.chunkPoints = chunkPoints;
    this.mutableTail = mutableTail;
  }

  get sealedCount() {
    return this.sealed;
  }

  // Bytes retained for sealed points: 32 per point, versus a point object
  // plus its array slot in the live draft.
  get retainedBytes() {
    let bytes = 0;
    for (const chunk of this.chunks) bytes += chunk.byteLength;
    return bytes;
  }

  stats() {
    return { sealed: this.sealed, chunks: this.chunks.length, retainedBytes: this.retainedBytes };
  }

  // Seal and drop the processed prefix of the live array. Returns how many
  // points were sealed by this call (the array shrinks by that minus one,
  // for the anchor). Returns 0 when nothing is safe to release yet, or when
  // the array no longer continues the sealed prefix (truncated, replaced,
  // or a different draft): the caller then keeps the full array as today.
  release(points: Point[], renderedCount: number): number {
    if (this.anchor !== null && points[0] !== this.anchor) return 0;
    const rendered = Math.min(renderedCount, points.length);
    // Logical points available: sealed prefix plus live tail minus anchor.
    const liveLogical = points.length - (this.anchor === null ? 0 : 1);
    const sealable = Math.min(rendered - (this.anchor === null ? 0 : 1), liveLogical - this.mutableTail);
    const count = Math.floor(sealable / this.chunkPoints) * this.chunkPoints;
    if (count <= 0) return 0;

    const start = this.anchor === null ? 0 : 1;
    for (let from = 0; from < count; from += this.chunkPoints) {
      const size = Math.min(this.chunkPoints, count - from);
      const chunk = new Float64Array(size * STRIDE);
      for (let i = 0; i < size; i++) {
        const point = points[start + from + i];
        const o = i * STRIDE;
        chunk[o] = point.x;
        chunk[o + 1] = point.y;
        chunk[o + 2] = point.pressure ?? NaN;
        chunk[o + 3] = point.elapsedMs ?? NaN;
      }
      this.chunks.push(chunk);
    }
    this.sealed += count;
    // Drop the sealed points except the last one, kept as the join anchor.
    this.anchor = points[start + count - 1];
    points.splice(0, start + count - 1);
    return count;
  }

  // Exact original points: sealed prefix plus the live tail (whose first
  // point is the anchor duplicate and is dropped). With nothing sealed this
  // returns the live array itself, so short strokes pay nothing.
  materialize(points: Point[]): Point[] {
    if (this.sealed === 0) return points;
    const tailFrom = points[0] === this.anchor ? 1 : 0;
    const out: Point[] = new Array(this.sealed + Math.max(0, points.length - tailFrom));
    let at = 0;
    for (const chunk of this.chunks) {
      for (let o = 0; o < chunk.length; o += STRIDE) {
        const point: Point = { x: chunk[o], y: chunk[o + 1] };
        if (!Number.isNaN(chunk[o + 2])) point.pressure = chunk[o + 2];
        if (!Number.isNaN(chunk[o + 3])) point.elapsedMs = chunk[o + 3];
        out[at++] = point;
      }
    }
    for (let i = tailFrom; i < points.length; i++) out[at++] = points[i];
    return out;
  }

  reset() {
    this.chunks = [];
    this.sealed = 0;
    this.anchor = null;
  }
}
