import type { Point } from '../types/harmony';

// Derived, disposable chain over one append-only live stroke.
//
// The stroke point array stays the source of truth. This chain only mirrors
// it so a frame can pay for the new segment instead of the whole stroke:
// sealed links are immutable summaries (count, bounds, optional payload),
// and only the open tail link plus a small mutable window are revalidated
// per frame. Sealing is the caller's cue to rasterize a checkpoint for that
// link; after that, evictSealed can drop the payload and keep the summary.
//
// Contract: points older than the mutable window must not change in place.
// The stabilizer only moves the tip, so sealing behind a window is safe for
// live strokes. If the array is truncated or replaced, sync rebuilds and
// reports it, and the caller falls back to one full repaint that frame.

export type ChainRect = { x: number; y: number; width: number; height: number };

export type ChainLink = {
  start: number;
  count: number;
  bounds: ChainRect;
  sealed: boolean;
  evicted: boolean;
};

export type ChainSync = {
  appended: number;
  rebuilt: boolean;
  sealedLinks: ChainLink[];
};

type Link = ChainLink & { values: Float64Array | null; used: number };

const STRIDE = 3; // x, y, pressure

export class StrokeChain {
  private links: Link[] = [];
  private length = 0;
  private lastPoint: Point | undefined;
  private bounds: ChainRect | null = null;
  private dirty: ChainRect | null = null;
  private readonly chunkPoints: number;
  private readonly mutableTail: number;

  constructor(chunkPoints = 256, mutableTail = 64) {
    if (!Number.isSafeInteger(chunkPoints) || chunkPoints < 8) {
      throw new RangeError('chunkPoints must be an integer >= 8');
    }
    if (!Number.isSafeInteger(mutableTail) || mutableTail < 0) {
      throw new RangeError('mutableTail must be a nonnegative integer');
    }
    this.chunkPoints = chunkPoints;
    this.mutableTail = mutableTail;
  }

  get pointCount() { return this.length; }
  get linkCount() { return this.links.length; }

  // Whole-stroke bounds in O(1), maintained incrementally on append.
  strokeBounds(): ChainRect | null {
    return this.bounds ? { ...this.bounds } : null;
  }

  // Bounds of everything appended or edited since the last take, padded and
  // rounded out to tile edges. This is the repaint area a frame should pay
  // for, instead of the whole stroke footprint.
  takeDirty(pad = 0, tile = 64): ChainRect | null {
    const dirty = this.dirty;
    this.dirty = null;
    if (!dirty) return null;
    const x = Math.floor((dirty.x - pad) / tile) * tile;
    const y = Math.floor((dirty.y - pad) / tile) * tile;
    const right = Math.ceil((dirty.x + dirty.width + pad) / tile) * tile;
    const bottom = Math.ceil((dirty.y + dirty.height + pad) / tile) * tile;
    return { x, y, width: right - x, height: bottom - y };
  }

  sync(points: Point[]): ChainSync {
    let rebuilt = false;
    if (points.length < this.length ||
        (this.length > 0 && points[this.length - 1] !== this.lastPoint)) {
      this.reset();
      rebuilt = true;
    }
    // Revalidate only the mutable window. An in-place edit inside it
    // truncates the chain back to the edited point and re-appends from
    // there, so the cost stays proportional to the window, not the stroke.
    if (!rebuilt && this.length > 0) {
      const from = Math.max(this.sealedCount(), this.length - this.mutableTail);
      const edited = this.firstMismatch(points, from);
      if (edited >= 0) this.truncate(edited);
    }
    const appended = points.length - this.length;
    for (let i = this.length; i < points.length; i++) this.append(points[i]);
    this.lastPoint = points[points.length - 1];
    return { appended, rebuilt, sealedLinks: this.sealReady() };
  }

  // Read points from an index, for painting only the new segment. Returns
  // null when part of the range was evicted: replay from the source array.
  readFrom(index: number): Point[] | null {
    if (index < 0 || index > this.length) return null;
    const out: Point[] = [];
    for (const link of this.links) {
      if (link.start + link.count <= index) continue;
      if (!link.values) return null;
      const from = Math.max(0, index - link.start);
      for (let i = from; i < link.used; i++) {
        const o = i * STRIDE;
        out.push({ x: link.values[o], y: link.values[o + 1], pressure: link.values[o + 2] });
      }
    }
    return out;
  }

  // Drop oldest sealed payloads until retained payload fits the budget.
  // Summaries stay, so bounds and counts remain O(1). Only evict links the
  // caller has already checkpointed into a raster.
  evictSealed(maxPayloadBytes: number): number {
    let retained = this.payloadBytes();
    let evicted = 0;
    for (const link of this.links) {
      if (retained <= maxPayloadBytes) break;
      if (!link.sealed || !link.values) continue;
      retained -= link.values.byteLength;
      link.values = null;
      link.evicted = true;
      evicted++;
    }
    return evicted;
  }

  stats() {
    let sealed = 0;
    let evicted = 0;
    for (const link of this.links) {
      if (link.sealed) sealed++;
      if (link.evicted) evicted++;
    }
    return {
      points: this.length,
      links: this.links.length,
      sealed,
      evicted,
      payloadBytes: this.payloadBytes(),
    };
  }

  reset() {
    this.links = [];
    this.length = 0;
    this.lastPoint = undefined;
    this.bounds = null;
    this.dirty = null;
  }

  private payloadBytes() {
    let bytes = 0;
    for (const link of this.links) if (link.values) bytes += link.values.byteLength;
    return bytes;
  }

  private sealedCount() {
    let count = 0;
    for (const link of this.links) if (link.sealed) count += link.count;
    return count;
  }

  private firstMismatch(points: Point[], from: number): number {
    for (let i = from; i < this.length; i++) {
      const link = this.linkAt(i);
      if (!link?.values) continue;
      const o = (i - link.start) * STRIDE;
      const p = points[i];
      if (link.values[o] !== p.x || link.values[o + 1] !== p.y ||
          link.values[o + 2] !== (p.pressure ?? 1)) return i;
    }
    return -1;
  }

  private linkAt(index: number): Link | undefined {
    // Links are uniform except the tail, so this is arithmetic, not a scan.
    return this.links[Math.floor(index / this.chunkPoints)];
  }

  private truncate(to: number) {
    while (this.links.length && this.links[this.links.length - 1].start >= to) {
      this.links.pop();
    }
    const tail = this.links[this.links.length - 1];
    if (tail && tail.start + tail.used > to) {
      tail.used = to - tail.start;
      tail.count = tail.used;
      tail.sealed = false;
      tail.bounds = this.linkBounds(tail);
    }
    this.length = to;
    this.bounds = null;
    for (const link of this.links) this.growBounds(link.bounds);
    this.dirty = null;
    for (const link of this.links) {
      if (link.start + link.count > Math.max(0, to - this.mutableTail)) {
        this.growDirty(link.bounds);
      }
    }
  }

  private append(point: Point) {
    let tail = this.links[this.links.length - 1];
    if (!tail || tail.used >= this.chunkPoints) {
      tail = {
        start: this.length, count: 0, used: 0, sealed: false, evicted: false,
        bounds: { x: point.x, y: point.y, width: 0, height: 0 },
        values: new Float64Array(this.chunkPoints * STRIDE),
      };
      this.links.push(tail);
    }
    const o = tail.used * STRIDE;
    tail.values![o] = point.x;
    tail.values![o + 1] = point.y;
    tail.values![o + 2] = point.pressure ?? 1;
    tail.used++;
    tail.count = tail.used;
    this.length++;
    const rect = { x: point.x, y: point.y, width: 0, height: 0 };
    tail.bounds = union(tail.bounds, rect);
    this.growBounds(rect);
    this.growDirty(rect);
  }

  private sealReady(): ChainLink[] {
    const sealed: ChainLink[] = [];
    const sealable = this.length - this.mutableTail;
    for (const link of this.links) {
      if (link.sealed || link.used < this.chunkPoints) continue;
      if (link.start + link.count > sealable) break;
      link.sealed = true;
      sealed.push(summary(link));
    }
    return sealed;
  }

  private linkBounds(link: Link): ChainRect {
    let bounds: ChainRect | null = null;
    if (link.values) {
      for (let i = 0; i < link.used; i++) {
        const o = i * STRIDE;
        const rect = { x: link.values[o], y: link.values[o + 1], width: 0, height: 0 };
        bounds = bounds ? union(bounds, rect) : rect;
      }
    }
    return bounds ?? { x: 0, y: 0, width: 0, height: 0 };
  }

  private growBounds(rect: ChainRect) {
    this.bounds = this.bounds ? union(this.bounds, rect) : { ...rect };
  }

  private growDirty(rect: ChainRect) {
    this.dirty = this.dirty ? union(this.dirty, rect) : { ...rect };
  }
}

function union(a: ChainRect, b: ChainRect): ChainRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.width, b.x + b.width);
  const bottom = Math.max(a.y + a.height, b.y + b.height);
  return { x, y, width: right - x, height: bottom - y };
}

function summary(link: Link): ChainLink {
  return {
    start: link.start, count: link.count, bounds: { ...link.bounds },
    sealed: link.sealed, evicted: link.evicted,
  };
}
