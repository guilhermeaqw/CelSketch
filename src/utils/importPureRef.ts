type Images = Awaited<ReturnType<typeof import('./pureRef').readPureRef>>;

export async function readPureRef(data: ArrayBuffer) {
  const worker = new Worker(new URL('./pureRef.worker.ts', import.meta.url), {type:'module'});
  let timer: number | undefined;
  try {
    return await new Promise<Images>((resolve,reject) => {
      timer = window.setTimeout(() => reject(Error('PureRef: tempo de leitura excedido')),60000);
      worker.onerror = () => reject(Error('PureRef: falha ao carregar o leitor'));
      worker.onmessage = ({data}) => data.items ? resolve(data.items) : reject(Error(data.message));
      worker.postMessage(data,[data]);
    });
  } finally {
    window.clearTimeout(timer);
    worker.terminate();
  }
}
