import { clipPreviews } from './clipPreview';

// Pull protocol: the first message carries the file, every later one asks for
// the next candidate, so databases past the first valid preview never open.
let previews: ReturnType<typeof clipPreviews> | undefined;

self.onmessage = async ({data}: MessageEvent<Uint8Array | null>) => {
  try {
    if (data) previews = clipPreviews(data);
    const step = await previews?.next();
    if (!step || step.done) return self.postMessage({done: true});
    // Previews are views into the file or the WASM heap: copy before transfer.
    const bytes = step.value.bytes.slice();
    self.postMessage({preview: {...step.value, bytes}}, {transfer: [bytes.buffer]});
  } catch {
    self.postMessage({done: true});
  }
};
