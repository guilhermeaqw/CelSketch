import type { HistorySnapshot, SceneTab } from './types';
import type { Stroke } from '../types/harmony';

// The store owns the active layers and history. syncActiveTabInList restores
// all three on departure. A stale layer tree can pin evicted strokes even
// when both history stacks are empty. Never mutate the incoming tab.
export function releaseActiveHistory(tabs: SceneTab[], activeId: string): SceneTab[] {
  return tabs.map(tab => tab.id === activeId && (tab.layers.length || tab.undoStack.length || tab.redoStack.length)
    ? { ...tab, layers: [], undoStack: [], redoStack: [] }
    : tab);
}

// Per scene and direction. Undo/redo move entries, edits discard redo.
// The newest action is mandatory. HISTORY_BYTES caps additional retained data.
export const HISTORY_LIMIT = 256;
export const HISTORY_BYTES = 128 * 1024 * 1024;

// Snapshots contain plain immutable project data. Cache estimates weakly so
// pruning the last reference also releases the cached accounting information.
const sizes = new WeakMap<object, number>();
const differences = new WeakMap<HistorySnapshot, WeakMap<HistorySnapshot, number>>();
// Result -> exact base -> added payload bytes. Neither array pins the other.
const prefixes = new WeakMap<Stroke[], WeakMap<object, number>>();

// A materialized held cel copies every stroke header (new ids, shared
// points). Without this, the first history comparison against the origin
// cel walks all copied headers on pen-up, which is the commit-time peak
// for eraser/alpha-lock strokes on held frames. Registering the origin
// lets estimate charge the header delta in O(1). Kept separate from
// prefixes: copied strokes are not the origin strokes, so direct-append
// and draft-following checks must not claim they are.
const MATERIALIZED_HEADER_BYTES = 768;
const origins = new WeakMap<Stroke[], { origin: WeakRef<Stroke[]>; delta: number }>();
const derived = new WeakMap<Stroke[], { origin: WeakRef<Stroke[]>; added: number; forward: number }>();

// The adjacent snapshot may hold the origin cel itself or an append-prefix
// of it (the state before the last strokes were added to that cel).
function derivesFrom(candidate: unknown, originRef: WeakRef<Stroke[]>): boolean {
  const origin = originRef.deref();
  return !!origin && (candidate === origin || prefixes.get(origin)?.has(candidate as object) === true);
}

export function registerMaterializedStrokes(copy: Stroke[], origin: Stroke[]) {
  if (copy.length) {
    origins.set(copy, { origin: new WeakRef(origin), delta: copy.length * MATERIALIZED_HEADER_BYTES });
  }
}

const tokens = new WeakMap<Stroke[], object>();
export function strokeIdentity(marks: Stroke[]) {
  let token = tokens.get(marks);
  if (!token) tokens.set(marks, token = {});
  return token;
}
export function followsDraft(token: object, result: Stroke[]) {
  return prefixes.get(result)?.has(token) === true;
}

export function isDirectStrokeAppend(base: Stroke[], result: Stroke[]) {
  return prefixes.get(result)?.has(base) === true;
}

export function appendHistoryStrokes(base: Stroke[], added: Stroke[]): Stroke[] {
  const result = base.concat(added);
  let addedBytes = 0;
  for (const stroke of added) {
    addedBytes += estimate(stroke);
  }
  // Adjacent snapshots only need the delta. Defer scanning an uncached
  // base until a comparison actually needs the full array size.
  const baseBytes = sizes.get(base);
  if (baseBytes !== undefined) sizes.set(result, baseBytes + added.length * 8 + addedBytes);
  const keys = new WeakMap<object,number>([[base,addedBytes]]);
  const token = tokens.get(base);
  if (token) keys.set(token,addedBytes);
  prefixes.set(result, keys);
  const materialized = origins.get(base);
  const origin = materialized?.origin.deref();
  if (materialized && origin && origin !== base) {
    derived.set(result, {
      origin: materialized.origin,
      added: addedBytes + materialized.delta,
      forward: materialized.delta
    });
    // Further appends to this cel still derive from the same origin.
    origins.set(result, materialized);
  }
  return result;
}

function estimate(value: unknown, adjacent?: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'string') return 24 + value.length * 2;
  if (typeof value !== 'object') return 8;
  if (value === adjacent) return 0;

  const other = adjacent && typeof adjacent === 'object' ? adjacent : undefined;
  if (!other) {
    const cached = sizes.get(value);
    if (cached !== undefined) return cached;
  }
  let bytes = 64;
  if (Array.isArray(value)) {
    bytes += 8 * value.length;
    const peer = Array.isArray(other) ? other : undefined;
    if (peer) {
      if (prefixes.get(peer)?.has(value)) return bytes;
      // Undo builds redo in reverse order. Slots are already charged above.
      const addedBytes = prefixes.get(value)?.get(peer);
      if (addedBytes !== undefined) return bytes + addedBytes;
      // Materialized held cel: charge the copied-header delta, not a walk
      // over every header. Forward pins the origin headers; reverse also
      // pins the appended payload.
      const fromOrigin = derived.get(peer as Stroke[]);
      if (fromOrigin && derivesFrom(value, fromOrigin.origin)) return bytes + fromOrigin.forward;
      const toOrigin = derived.get(value as Stroke[]);
      if (toOrigin && derivesFrom(peer, toOrigin.origin)) return bytes + toOrigin.added;
    }
    const first = value[0];
    // Account for Point[] in constant time, including pressure and timing.
    if (first && typeof first.x === 'number' && typeof first.y === 'number' && !('id' in first)) {
      bytes += 96 * value.length;
    } else {
      for (let i = 0; i < value.length; i++) {
        if (peer && value[i] === peer[i]) continue;
        bytes += estimate(value[i], peer?.[i]);
      }
    }
  } else {
    const record = value as Record<string, unknown>;
    const peer = other as Record<string, unknown> | undefined;
    for (const key of Object.keys(record)) {
      bytes += 32 + estimate(record[key], peer?.[key]);
    }
  }
  if (!other) sizes.set(value, bytes);
  return bytes;
}

// Charge each older snapshot relative to its immediate successor.
// Moved objects can be overcounted, never serialized or copied.
function retained(older: HistorySnapshot, newer: HistorySnapshot) {
  let pairs = differences.get(older);
  if (!pairs) differences.set(older, pairs = new WeakMap());
  const cached = pairs.get(newer);
  if (cached !== undefined) return cached;
  const bytes = estimate(older, newer);
  pairs.set(newer, bytes);
  return bytes;
}

export function pushHistory(stack: readonly HistorySnapshot[], snapshot: HistorySnapshot): HistorySnapshot[] {
  let start = stack.length;
  let remaining = HISTORY_BYTES;
  let newer = snapshot;
  while (start > 0 && stack.length - start < HISTORY_LIMIT - 1) {
    const older = stack[start - 1];
    const extra = retained(older, newer);
    if (!Number.isSafeInteger(extra) || extra < 0 || extra > remaining) break;
    remaining -= extra;
    newer = older;
    start--;
  }
  const result = stack.slice(start);
  result.push(snapshot);
  return result;
}
