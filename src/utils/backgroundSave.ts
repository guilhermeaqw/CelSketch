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

// Hold a single immutable revision. Separate messages keep structured cloning
// of a deep layer stack from blocking input for the entire project at once.
export async function packInBackground(data: HarmonyProjectData): Promise<Uint8Array> {
  const worker = new Worker(new URL('./projectPack.worker.ts', import.meta.url), { type: 'module' });
  let timeout: number | undefined;
  let stopped = false;
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      timeout = window.setTimeout(() => reject(new Error('Project packing timeout')), 120000);
      worker.onerror = event => {
        event.preventDefault();
        reject(new Error(event.message));
      };
      worker.onmessageerror = () => reject(new Error('Worker message error'));
      worker.onmessage = ({data: bytes}) => {
        if (bytes instanceof Uint8Array && bytes.length > 4 && bytes[0] === 80 && bytes[1] === 75) resolve(bytes);
        else reject(new Error('Invalid packed project'));
      };
      const {layers, ...header} = data;
      let deadline = performance.now() + 3;
      worker.postMessage({header});
      let index = 0;
      let pendingCost = 0;
      function send() {
        if (stopped) return;
        try {
          while (index < layers.length) {
            if (performance.now() >= deadline) {
              window.setTimeout(() => {
                deadline = performance.now() + 3;
                send();
              }, 0);
              return;
            }
            const start = index;
            let remaining = batchBudget;
            while (index < layers.length && remaining > 0) {
              pendingCost ||= cloneCost(layers[index]);
              if (pendingCost > remaining) break;
              remaining -= pendingCost;
              pendingCost = 0;
              index++;
            }
            worker.postMessage({layers: layers.slice(start, index)});
          }
          worker.postMessage({count: layers.length});
        } catch (error) {
          reject(error);
        }
      }
      send();
    });
  } finally {
    stopped = true;
    window.clearTimeout(timeout);
    worker.terminate();
  }
}
