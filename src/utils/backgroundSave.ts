import type { DrawingLayer, HarmonyProjectData, Point, Stroke } from '../types/harmony';

// Approximate clone work in point equivalents. Stop as soon as a layer
// deserves its own message, without walking points or encoding assets.
const batchBudget = 2048;
function cloneCost(layer: DrawingLayer): number {
  let cost = 32; // At most 64 empty layers per message.
  for (const frame in layer.frames) {
    const strokes = layer.frames[frame];
    if (!strokes) continue;
    cost += 8 + strokes.length * 16;
    if (cost >= batchBudget) return batchBudget;
    for (const stroke of strokes) {
      if (stroke.imageDataUrl || stroke.pressureMapping?.stamp ||
          stroke.clipPolys?.length || stroke.extraPolys?.length) return batchBudget;
      cost += stroke.points?.length ?? 0;
      if (cost >= batchBudget) return batchBudget;
    }
  }
  return cost;
}

// One worker is reused across saves (autosave every minute should not pay
// worker startup + JSZip load each time), and only what changed since the
// last successful pack crosses the thread boundary: the document is
// immutable, so a layer/header field with the same identity is the same
// content the worker already retains. The packed format is unchanged.
// After 3 idle minutes the worker is released with its retained revision;
// the next save simply sends everything again, as before.
const idleReleaseMs = 180000;
type Header = Omit<HarmonyProjectData, 'layers'>;
// A changed layer used to cross whole in one postMessage: the active layer
// changes on every stroke, so each autosave structured-cloned every frame
// and point of it in a single main-thread block, however well the other
// layers were batched. Layers over the budget now travel in pieces (shell,
// stroke batches, point batches) that the worker reassembles into the exact
// same layer; the send loop's 3ms slices bound each clone. Only a stroke
// carrying an asset (image/stamp/polys) still travels whole, alone.
type Entry =
  | { reuse: number }
  | { layer: DrawingLayer }
  | { begin: DrawingLayer }
  | { strokes: { frame: string; strokes: Stroke[] } }
  | { points: Point[] }
  | { end: true };
type Piece = { entry: Entry; cost: number };

const pieceBudget = 1024;
function* layerPieces(layer: DrawingLayer): Generator<Piece> {
  const cost = cloneCost(layer);
  if (cost < batchBudget) {
    yield { entry: { layer }, cost };
    return;
  }
  // The worker creates each cel on receipt, including empty exposures.
  // Avoid cloning an unbounded frame table before the first time slice.
  yield { entry: { begin: { ...layer, frames: {} } }, cost: 32 };
  for (const frame in layer.frames) {
    if (!Object.prototype.hasOwnProperty.call(layer.frames, frame)) continue;
    const strokes = layer.frames[Number(frame)];
    if (!strokes?.length) {
      yield { entry: { strokes: { frame, strokes: [] } }, cost: 8 };
      continue;
    }
    let batch: Stroke[] = [];
    let batchCost = 8;
    function* flush(): Generator<Piece> {
      if (batch.length) yield { entry: { strokes: { frame, strokes: batch } }, cost: batchCost };
      batch = [];
      batchCost = 8;
    }
    for (const stroke of strokes) {
      const points = stroke.points?.length ?? 0;
      const asset = stroke.imageDataUrl || stroke.pressureMapping?.stamp ||
        stroke.clipPolys?.length || stroke.extraPolys?.length;
      if (points > pieceBudget) {
        // Even an asset stroke slices its points; only the asset itself
        // (image/stamp/polys in the shell) crosses in one clone, alone.
        yield* flush();
        yield {
          entry: { strokes: { frame, strokes: [{ ...stroke, points: stroke.points.slice(0, pieceBudget) }] } },
          cost: asset ? batchBudget : 16 + pieceBudget
        };
        for (let at = pieceBudget; at < points; at += pieceBudget) {
          const slice = stroke.points.slice(at, at + pieceBudget);
          yield { entry: { points: slice }, cost: slice.length };
        }
      } else if (asset) {
        yield* flush();
        yield { entry: { strokes: { frame, strokes: [stroke] } }, cost: batchBudget };
      } else {
        if (batchCost + 16 + points > pieceBudget) yield* flush();
        batch.push(stroke);
        batchCost += 16 + points;
      }
    }
    yield* flush();
  }
  yield { entry: { end: true }, cost: 1 };
}

function* projectPieces(layers: DrawingLayer[], retained: Map<DrawingLayer, number>): Generator<Piece> {
  for (const layer of layers) {
    const reuse = retained.get(layer);
    if (reuse === undefined) yield* layerPieces(layer);
    else yield { entry: { reuse }, cost: 1 };
  }
}

let worker: Worker | null = null;
let lastSent: { header: Header; layers: DrawingLayer[] } | null = null;
let queue: Promise<unknown> = Promise.resolve();
let nextId = 0;
let idleTimer: number | undefined;
let idleRelease: number | undefined;
const pending = new Map<number, { resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void }>();

function dropWorker() {
  worker?.terminate();
  worker = null;
  lastSent = null;
  cancelIdleRelease();
}

function cancelIdleRelease() {
  window.clearTimeout(idleTimer);
  if (idleRelease !== undefined) window.cancelIdleCallback(idleRelease);
  idleTimer = idleRelease = undefined;
}

function ensureWorker(): Worker {
  if (worker) return worker;
  const created = new Worker(new URL('./projectPack.worker.ts', import.meta.url), { type: 'module' });
  created.onmessage = ({ data }: MessageEvent<{ id: number; bytes: Uint8Array | null }>) => {
    const job = pending.get(data?.id);
    if (!job) return;
    pending.delete(data.id);
    if (data.bytes instanceof Uint8Array && data.bytes.length > 4 &&
        data.bytes[0] === 80 && data.bytes[1] === 75) job.resolve(data.bytes);
    else job.reject(new Error('Invalid packed project'));
  };
  created.onerror = event => {
    event.preventDefault();
    const jobs = [...pending.values()];
    pending.clear();
    dropWorker();
    for (const job of jobs) job.reject(new Error(event.message));
  };
  created.onmessageerror = () => {
    const jobs = [...pending.values()];
    pending.clear();
    dropWorker();
    for (const job of jobs) job.reject(new Error('Worker message error'));
  };
  worker = created;
  return created;
}

function scheduleIdleRelease() {
  cancelIdleRelease();
  function release() {
    idleRelease = undefined;
    if ((window as Window & { __celsketchDrawing?: boolean }).__celsketchDrawing) {
      idleTimer = window.setTimeout(waitForIdle, 500);
      return;
    }
    dropWorker();
  }
  function waitForIdle() {
    idleTimer = undefined;
    if (window.requestIdleCallback) idleRelease = window.requestIdleCallback(release, { timeout: 5000 });
    else release();
  }
  idleTimer = window.setTimeout(waitForIdle, idleReleaseMs);
}

async function packOnce(data: HarmonyProjectData): Promise<Uint8Array> {
  cancelIdleRelease();
  const target = ensureWorker();
  const id = ++nextId;
  const { layers, ...header } = data;
  const headerKeys = Object.keys(header);
  const changedHeader: Record<string, unknown> = {};
  for (const key of headerKeys) {
    const value = (header as Record<string, unknown>)[key];
    if (!lastSent || (lastSent.header as Record<string, unknown>)[key] !== value) {
      changedHeader[key] = value;
    }
  }
  const retainedIndex = new Map<DrawingLayer, number>();
  lastSent?.layers.forEach((layer, index) => {
    if (!retainedIndex.has(layer)) retainedIndex.set(layer, index);
  });
  const pieces = projectPieces(layers, retainedIndex);

  let timeout: number | undefined;
  let stopped = false;
  try {
    const bytes = await new Promise<Uint8Array>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      timeout = window.setTimeout(() => {
        pending.delete(id);
        stopped = true;
        dropWorker();
        reject(new Error('Project packing timeout'));
      }, 120000);
      // Hold a single immutable revision. Separate messages keep structured
      // cloning of a deep layer stack from blocking input all at once.
      let deadline = performance.now() + 3;
      target.postMessage({ id, header: changedHeader, headerKeys });
      // Pieces are pulled lazily inside the time slices, so slicing a huge
      // layer's point arrays is spread out with the clones themselves.
      let next = pieces.next();
      function send() {
        if (stopped) return;
        try {
          while (!next.done) {
            if (performance.now() >= deadline) {
              window.setTimeout(() => {
                deadline = performance.now() + 3;
                send();
              }, 0);
              return;
            }
            const batch: Entry[] = [];
            let remaining = batchBudget;
            while (!next.done && remaining > 0) {
              if (next.value.cost > remaining && batch.length) break;
              remaining -= next.value.cost;
              batch.push(next.value.entry);
              next = pieces.next();
            }
            target.postMessage({ id, entries: batch });
          }
          target.postMessage({ id, count: layers.length });
        } catch (error) {
          pending.delete(id);
          reject(error);
        }
      }
      send();
    });
    // Only a successful pack advances the retained revision, on both sides.
    lastSent = { header, layers: layers.slice() };
    return bytes;
  } finally {
    stopped = true;
    window.clearTimeout(timeout);
    if (worker) scheduleIdleRelease();
  }
}

export function packInBackground(data: HarmonyProjectData): Promise<Uint8Array> {
  // Serialized: the retained revision is a single chain of identities.
  const task = queue.then(() => packOnce(data));
  queue = task.catch(() => {});
  return task;
}
