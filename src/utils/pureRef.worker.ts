import { readPureRef } from './pureRef';

self.onmessage = async ({data}: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage({items: await readPureRef(data)});
  } catch (error) {
    self.postMessage({message: error instanceof Error ? error.message : 'PureRef: falha ao abrir'});
  }
};
