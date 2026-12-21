type Preview = { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; area: number };
type Reply = { preview?: Preview; done?: true };

// Runs the CLIP scan and its SQLite reader off the UI thread, like PureRef.
// Takes ownership of the file buffer: it is transferred to the worker.
export async function* clipPreviews(bytes: Uint8Array): AsyncGenerator<Preview> {
  const worker = new Worker(new URL('./clipPreview.worker.ts', import.meta.url), {type:'module'});
  const ask = (message: Uint8Array | null, transfer: Transferable[] = []) =>
    new Promise<Reply>((resolve,reject) => {
      const timer = window.setTimeout(() => reject(Error('CLIP: tempo de leitura excedido')),60000);
      worker.onerror = () => { window.clearTimeout(timer); reject(Error('CLIP: falha ao carregar o leitor')); };
      worker.onmessage = ({data}: MessageEvent<Reply>) => { window.clearTimeout(timer); resolve(data); };
      worker.postMessage(message,transfer);
    });
  try {
    for (let reply = await ask(bytes,[bytes.buffer]); reply.preview; reply = await ask(null)) {
      yield reply.preview;
    }
  } finally {
    worker.terminate();
  }
}
