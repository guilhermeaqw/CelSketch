import type { DrawingLayer } from '../../types/harmony';
import { registerGovernedCache, requestMemoryEnforce } from '../../utils/memoryGovernor.ts';
import { frameInvalidated, playbackInvalidation } from './playbackInvalidation.ts';

type PlaybackKey = {
  layersRef: DrawingLayer[];
  postProcessRef: unknown;
  cameraViewMode: boolean;
  width: number;
  height: number;
  imageTick: number;
  lightTable: boolean;
  activeLayerId: string;
};

// Mudanças globais de composição invalidam tudo; edição de cel invalida só
// os frames que exibiam aquele cel (ver playbackInvalidation).
function sameComposition(a: PlaybackKey, b: PlaybackKey) {
  return a.postProcessRef === b.postProcessRef &&
    a.cameraViewMode === b.cameraViewMode && a.width === b.width && a.height === b.height &&
    a.imageTick === b.imageTick && a.lightTable === b.lightTable &&
    (!a.lightTable || a.activeLayerId === b.activeLayerId);
}

export interface PlaybackCache {
  clear: () => void;
  dispose: () => void;
  prepare: (next: PlaybackKey) => void;
  capture: (index: number, source: HTMLCanvasElement, width: number, height: number, capacity: number) => void;
  canWarm: (index: number, capacity: number) => boolean;
  storeWarm: (index: number, frame: HTMLCanvasElement, capacity: number) => void;
  get: (index: number) => HTMLCanvasElement | undefined;
  /**
   * Leitura para scrub: devolve o frame só se a chave atual ainda vale para
   * ele, aplicando a invalidação por frame. Nunca limpa o cache inteiro por
   * mismatch de composição (ex.: scrub com light table não destrói o cache
   * que o próximo play vai usar).
   */
  peek: (next: PlaybackKey, index: number) => HTMLCanvasElement | undefined;
  /** Frames retidos, do menos para o mais recente (ordem de despejo LRU). */
  cachedFrames: () => number[];
  bytes: () => number;
  evict: (bytesToFree: number) => number;
}

// Governador: a fatia de playback (200 MiB no normal) agora se registra de
// verdade, somando todas as instâncias montadas, e despeja LRU sob pressão
// global. O frame mais recente nunca sai por aqui: é o que está na tela.
const mounted = new Set<PlaybackCache>();
registerGovernedCache({
  id: 'playback',
  priority: 25,
  estimateBytes: () => {
    let bytes = 0;
    for (const cache of mounted) bytes += cache.bytes();
    return bytes;
  },
  evict: (bytesToFree) => {
    let freed = 0;
    for (const cache of mounted) {
      if (freed >= bytesToFree) break;
      freed += cache.evict(bytesToFree - freed);
    }
    return freed;
  }
});

export function createPlaybackCache(): PlaybackCache {
  // Ordem de inserção = ordem LRU: get() move o frame para o fim, então o
  // despejo tira sempre o menos recentemente exibido. A admissão é
  // resistente a varredura: capturar com o cache cheio só despeja frame
  // nunca relido; se todos já foram relidos (loop maior que a capacidade),
  // o frame novo não entra e o working set do loop sobrevive, em vez de a
  // taxa de acerto ir a zero. As marcas de leitura zeram nesse momento,
  // então uma faixa nova (seek para longe) entra a partir do frame seguinte.
  const frames = new Map<number, { canvas: HTMLCanvasElement; hits: number }>();
  let key: PlaybackKey | null = null;
  let retainedBytes = 0;

  function frameBytes(frame: HTMLCanvasElement) {
    return frame.width * frame.height * 4;
  }

  function release(frame: HTMLCanvasElement) {
    retainedBytes -= frameBytes(frame);
    frame.width = 0;
    frame.height = 0;
  }

  function drop(index: number) {
    const entry = frames.get(index);
    if (!entry) return 0;
    frames.delete(index);
    const bytes = frameBytes(entry.canvas);
    release(entry.canvas);
    return bytes;
  }

  function clear() {
    frames.forEach(entry => release(entry.canvas));
    frames.clear();
    retainedBytes = 0;
    key = null;
    adapting = false;
    lastIndex = null;
  }

  function prepare(next: PlaybackKey) {
    if (key && sameComposition(key, next)) {
      if (key.layersRef !== next.layersRef) {
        const invalidated = playbackInvalidation(key.layersRef, next.layersRef);
        if (invalidated === 'all') {
          clear();
        } else if (invalidated.length) {
          for (const index of [...frames.keys()]) {
            if (frameInvalidated(invalidated, index)) drop(index);
          }
        }
      }
      key = next;
      return;
    }
    clear();
    key = next;
  }

  // Admissão resistente a varredura. Com o cache cheio, um frame novo só
  // entra despejando um nunca relido se já existe evidência de reuso (algum
  // frame relido): no primeiro passe de um loop maior que a capacidade,
  // nada foi relido ainda e os primeiros frames ficam, em vez de cada frame
  // novo despejar o próximo do loop. Um salto de frame (seek para longe da
  // faixa cacheada) liga o modo de adaptação, que volta a admitir
  // despejando o LRU até o próximo acerto; sequência nunca liga, porque
  // varredura sequencial é exatamente o caso do loop.
  let adapting = false;
  let lastIndex: number | null = null;
  function makeRoom(capacity: number) {
    while (frames.size >= capacity) {
      let victim: number | undefined;
      let anyHit = false;
      for (const [index, entry] of frames) {
        if (entry.hits > 0) anyHit = true;
        else if (victim === undefined) victim = index;
      }
      if (victim !== undefined && (adapting || anyHit)) {
        drop(victim);
        continue;
      }
      if (victim === undefined) {
        // Todos relidos: working set do loop. Zera as marcas para uma
        // faixa nova poder entrar depois, mas este frame não entra.
        for (const entry of frames.values()) entry.hits = 0;
      }
      return false;
    }
    return true;
  }

  function capture(index: number, source: HTMLCanvasElement, width: number, height: number, capacity: number) {
    if (capacity < 1 || frames.has(index)) return;
    if (lastIndex !== null && Math.abs(index - lastIndex) > 1 && frames.size >= capacity) {
      adapting = true;
    }
    lastIndex = index;
    if (!makeRoom(capacity)) return;
    const snap = document.createElement('canvas');
    snap.width = width;
    snap.height = height;
    const context = snap.getContext('2d');
    if (!context) {
      snap.width = snap.height = 0;
      return;
    }
    context.drawImage(source, 0, 0, width, height);
    frames.set(index, { canvas: snap, hits: 0 });
    retainedBytes += frameBytes(snap);
    requestMemoryEnforce();
  }

  function canWarm(index: number, capacity: number) {
    return !frames.has(index) && frames.size < capacity;
  }

  function storeWarm(index: number, frame: HTMLCanvasElement, capacity: number) {
    if (!canWarm(index, capacity)) {
      frame.width = frame.height = 0;
      return;
    }
    frames.set(index, { canvas: frame, hits: 0 });
    retainedBytes += frameBytes(frame);
    requestMemoryEnforce();
  }

  function get(index: number) {
    const entry = frames.get(index);
    if (!entry) return undefined;
    entry.hits++;
    adapting = false;
    lastIndex = index;
    frames.delete(index);
    frames.set(index, entry);
    return entry.canvas;
  }

  function peek(next: PlaybackKey, index: number) {
    if (!key || !sameComposition(key, next)) return undefined;
    prepare(next);
    return get(index);
  }

  function evict(bytesToFree: number) {
    let freed = 0;
    // Mantém o frame mais recente: é o exibido agora ou o próximo do loop.
    while (freed < bytesToFree && frames.size > 1) {
      const oldest = frames.keys().next().value;
      if (oldest === undefined) break;
      freed += drop(oldest);
    }
    return freed;
  }

  const cache: PlaybackCache = {
    clear,
    dispose: () => {
      clear();
      mounted.delete(cache);
    },
    prepare,
    capture,
    canWarm,
    storeWarm,
    get,
    peek,
    cachedFrames: () => [...frames.keys()],
    bytes: () => retainedBytes,
    evict
  };
  mounted.add(cache);
  return cache;
}
