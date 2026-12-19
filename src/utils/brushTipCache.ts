import { memorySliceBytes, registerGovernedCache, requestMemoryEnforce } from './memoryGovernor.ts';

/**
 * Cache de superfícies de ponta de pincel (procedural, círculo binário, .sut
 * tingido) com teto em bytes de verdade.
 *
 * Antes cada mapa tinha só teto por contagem: o círculo binário sozinho
 * podia reter ~52 MiB teóricos (201 carimbos de 256x256) fora de qualquer
 * orçamento. Agora os três mapas somam na fatia 'brushTips' do governador,
 * despejam LRU ao passar da fatia e entram no despejo global sob pressão.
 * O teto por contagem de cada mapa continua valendo.
 */
const mounted = new Set<BrushTipCache>();
let tick = 0;

registerGovernedCache({
  id: 'brushTips',
  priority: 15,
  estimateBytes: () => {
    let bytes = 0;
    for (const cache of mounted) bytes += cache.bytes();
    return bytes;
  },
  evict: (bytesToFree) => {
    let freed = 0;
    // Despeja o menos recentemente usado entre todos os mapas, mantendo a
    // ponta mais recente: é a que o traço atual está usando.
    while (freed < bytesToFree) {
      let victim: BrushTipCache | undefined;
      let victimTick = Infinity;
      let total = 0;
      for (const cache of mounted) {
        total += cache.size;
        const oldest = cache.oldestTick();
        if (oldest !== undefined && oldest < victimTick) {
          victimTick = oldest;
          victim = cache;
        }
      }
      if (!victim || total <= 1) break;
      const bytes = victim.dropOldest();
      if (!bytes) break;
      freed += bytes;
    }
    return freed;
  }
});

function totalBytes() {
  let bytes = 0;
  for (const cache of mounted) bytes += cache.bytes();
  return bytes;
}

export class BrushTipCache {
  private entries = new Map<string, { canvas: HTMLCanvasElement; tick: number }>();
  private retainedBytes = 0;
  private maxCount: number;

  constructor(maxCount: number) {
    this.maxCount = maxCount;
    mounted.add(this);
  }

  get size() {
    return this.entries.size;
  }

  dispose() {
    for (const entry of this.entries.values()) entry.canvas.width = entry.canvas.height = 0;
    this.entries.clear();
    this.retainedBytes = 0;
    mounted.delete(this);
  }

  bytes() {
    return this.retainedBytes;
  }

  oldestTick() {
    return this.entries.values().next().value?.tick;
  }

  get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    entry.tick = ++tick;
    this.entries.set(key, entry);
    return entry.canvas;
  }

  set(key: string, canvas: HTMLCanvasElement) {
    const previous = this.entries.get(key);
    if (previous) {
      this.entries.delete(key);
      this.retainedBytes -= previous.canvas.width * previous.canvas.height * 4;
      if (previous.canvas !== canvas) previous.canvas.width = previous.canvas.height = 0;
    }
    this.entries.set(key, { canvas, tick: ++tick });
    this.retainedBytes += canvas.width * canvas.height * 4;
    this.trim();
    requestMemoryEnforce();
    return canvas;
  }

  /** Despeja a entrada menos recente deste mapa; devolve bytes liberados. */
  dropOldest() {
    const oldest = this.entries.entries().next().value;
    if (!oldest) return 0;
    const [key, entry] = oldest;
    this.entries.delete(key);
    const bytes = entry.canvas.width * entry.canvas.height * 4;
    this.retainedBytes -= bytes;
    entry.canvas.width = entry.canvas.height = 0;
    return bytes;
  }

  private trim() {
    while (this.entries.size > this.maxCount) this.dropOldest();
    // Teto em bytes somando todos os mapas de ponta. Mantém ao menos a
    // entrada mais recente de cada mapa para o traço atual não perder a
    // ponta que acabou de criar; o governador resolve o resto sob pressão.
    const cap = memorySliceBytes('brushTips');
    while (totalBytes() > cap && this.entries.size > 1) this.dropOldest();
  }
}
