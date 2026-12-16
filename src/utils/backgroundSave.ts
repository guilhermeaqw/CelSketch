import type { HarmonyProjectData } from '../types/harmony';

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
      worker.postMessage({header});
      let index = 0;
      function send() {
        if (stopped) return;
        try {
          const deadline = performance.now() + 3;
          while (index < layers.length) {
            worker.postMessage({layers: layers.slice(index,index+16)});
            index += 16;
            if (performance.now() >= deadline && index < layers.length) {
              window.setTimeout(send, 0);
              return;
            }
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
