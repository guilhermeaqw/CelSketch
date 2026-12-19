import type { DrawingLayer, HarmonyProjectData } from '../types/harmony';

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
type Entry = { reuse: number } | { layer: DrawingLayer };

let worker: Worker | null = null;
let lastSent: { header: Header; layers: DrawingLayer[] } | null = null;
let queue: Promise<unknown> = Promise.resolve();
let nextId = 0;
let idleTimer: number | undefined;
const pending = new Map<number, { resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void }>();

function dropWorker() {
  worker?.terminate();
  worker = null;
  lastSent = null;
  window.clearTimeout(idleTimer);
  idleTimer = undefined;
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
  window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(dropWorker, idleReleaseMs);
}

async function packOnce(data: HarmonyProjectData): Promise<Uint8Array> {
  window.clearTimeout(idleTimer);
  idleTimer = undefined;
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
  const entries: Entry[] = layers.map(layer => {
    const reuse = retainedIndex.get(layer);
    return reuse === undefined ? { layer } : { reuse };
  });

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
      let index = 0;
      let pendingCost = 0;
      const entryCost = (entry: Entry) => 'reuse' in entry ? 1 : cloneCost(entry.layer);
      function send() {
        if (stopped) return;
        try {
          while (index < entries.length) {
            if (performance.now() >= deadline) {
              window.setTimeout(() => {
                deadline = performance.now() + 3;
                send();
              }, 0);
              return;
            }
            const start = index;
            let remaining = batchBudget;
            while (index < entries.length && remaining > 0) {
              pendingCost ||= entryCost(entries[index]);
              if (pendingCost > remaining) break;
              remaining -= pendingCost;
              pendingCost = 0;
              index++;
            }
            target.postMessage({ id, entries: entries.slice(start, index) });
          }
          target.postMessage({ id, count: entries.length });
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
