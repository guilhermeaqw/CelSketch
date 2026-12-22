import {
  MEMORY_IDLE_CHUNK_BYTES, MEMORY_IDLE_MAX_DEFER_MS, MEMORY_IDLE_QUIET_MS,
  MEMORY_IDLE_SLICE_MS, MEMORY_IDLE_TIMEOUT_MS, memoryBudgetBytes,
  memoryLowWatermarkBytes, memoryProfile, setExplicitMemoryProfile,
  type MemoryProfile
} from './memoryBudget.ts';
import { createIdleSliceScheduler, nowMs } from './memoryIdle.ts';

// Orçamento/perfis/fatias moram em memoryBudget.ts e o agendamento em
// idle em memoryIdle.ts; re-exportados para a API pública não mudar.
export {
  MEMORY_BUDGET_MIB, MEMORY_IDLE_CHUNK_BYTES, MEMORY_IDLE_MAX_DEFER_MS,
  MEMORY_IDLE_QUIET_MS, MEMORY_IDLE_SLICE_MS, MEMORY_IDLE_TIMEOUT_MS,
  MEMORY_LOW_WATERMARK_RATIO, MEMORY_SLICES_MIB, memoryBudgetBytes,
  memoryLowWatermarkBytes, memoryProfile, memorySliceBytes
} from './memoryBudget.ts';
export type { MemoryProfile, MemorySliceId } from './memoryBudget.ts';

/**
 * Teto global de memória para caches DERIVADOS (reconstruíveis).
 * Nunca registra documento nem trabalho do usuário: só superfícies que
 * podem ser refeitas a partir do documento. Perfis/fatias em
 * memoryBudget.ts; agendamento em idle em memoryIdle.ts.
 *
 * Sob pressão (total > teto) despeja do cache de menor prioridade para
 * o maior, até a marca baixa (histerese: sem ela o cache despejado era
 * reconstruído e despejado de novo a cada traço). Caches observeOnly
 * só aparecem no relatório; o modo observação global desliga qualquer
 * despejo. Nunca síncrono: quem cresce um cache chama
 * requestMemoryEnforce(), que só anota o pedido; o despejo roda após
 * um silêncio sem pedidos novos, em idle fatiado, então nunca cai no
 * meio de um traço nem logo após o pen-up. Adiar é seguro porque cada
 * cache já tem teto próprio (fatia).
 *
 * Contabilidade: o crédito de um despejo é o delta medido de
 * estimateBytes() antes/depois, nunca o valor que evict() devolve.
 * Registrar o mesmo id duas vezes mantém os dois registros no total.
 */
let observeOnly = false;
let enforcing = false;
let deferredProfile: MemoryProfile | undefined;

/**
 * Fixa o perfil (ex.: 'alto'); null volta a seguir o modo eco global.
 * Não despeja na hora: agenda o despejo em idle e devolve um retrato do
 * estado atual (evicted vazio, deferred true se há pressão).
 */
export function setMemoryProfile(profile: MemoryProfile | null): MemoryEnforceResult {
  deferredProfile = undefined;
  setExplicitMemoryProfile(profile);
  const report = memoryReport();
  if (report.overBytes > 0) requestMemoryEnforce();
  return {
    profile: report.profile,
    budgetBytes: report.budgetBytes,
    targetBytes: report.lowWatermarkBytes,
    beforeBytes: report.totalBytes,
    afterBytes: report.totalBytes,
    overBytes: report.overBytes,
    observeOnly,
    deferred: report.overBytes > 0 && !observeOnly,
    evicted: []
  };
}

export function setMemoryGovernorObserveOnly(value: boolean) {
  observeOnly = value;
}

export function memoryGovernorObserveOnly() {
  return observeOnly;
}

export interface GovernedCache {
  id: string;
  /** Menor despeja primeiro; maior é mais caro de reconstruir. */
  priority: number;
  observeOnly?: boolean;
  estimateBytes: () => number;
  /** Despeja até liberar ~bytesToFree; devolve bytes estimados liberados. */
  evict?: (bytesToFree: number) => number;
}

// Um id pode ter mais de um registro vivo (ex.: duas instâncias do mesmo
// cache): todos contam no total até serem desregistrados, nenhum some da
// contabilidade por ser sobrescrito.
const caches = new Map<string, Set<GovernedCache>>();

export function registerGovernedCache(cache: GovernedCache) {
  let set = caches.get(cache.id);
  if (!set) {
    set = new Set();
    caches.set(cache.id, set);
  }
  set.add(cache);
  return () => {
    set.delete(cache);
    if (set.size === 0 && caches.get(cache.id) === set) caches.delete(cache.id);
  };
}

function safeBytes(cache: GovernedCache) {
  try {
    const bytes = cache.estimateBytes();
    return Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : 0;
  } catch {
    return 0;
  }
}

function allCaches() {
  const list: GovernedCache[] = [];
  for (const set of caches.values()) for (const cache of set) list.push(cache);
  return list.sort((a, b) => a.priority - b.priority);
}

export interface MemoryReport {
  profile: MemoryProfile;
  budgetBytes: number;
  lowWatermarkBytes: number;
  totalBytes: number;
  /** Bytes que podem sair por despejo (não observeOnly, com evict). */
  evictableBytes: number;
  /** Bytes só observados: contam no teto, nunca saem por aqui. */
  observeOnlyBytes: number;
  overBytes: number;
  observeOnly: boolean;
  caches: { id: string; priority: number; observeOnly: boolean; bytes: number }[];
}

export function memoryReport(): MemoryReport {
  const profile = memoryProfile();
  const budgetBytes = memoryBudgetBytes(profile);
  const byId = new Map<string, MemoryReport['caches'][number]>();
  let evictableBytes = 0;
  let observeOnlyBytes = 0;
  for (const cache of allCaches()) {
    const bytes = safeBytes(cache);
    const observed = !!cache.observeOnly || !cache.evict;
    if (observed) observeOnlyBytes += bytes;
    else evictableBytes += bytes;
    const row = byId.get(cache.id);
    if (row) {
      row.bytes += bytes;
      row.priority = Math.min(row.priority, cache.priority);
      row.observeOnly = row.observeOnly && observed;
    } else {
      byId.set(cache.id, { id: cache.id, priority: cache.priority, observeOnly: observed, bytes });
    }
  }
  const rows = [...byId.values()].sort((a, b) => a.priority - b.priority);
  const totalBytes = evictableBytes + observeOnlyBytes;
  return {
    profile,
    budgetBytes,
    lowWatermarkBytes: memoryLowWatermarkBytes(profile),
    totalBytes,
    evictableBytes,
    observeOnlyBytes,
    overBytes: Math.max(0, totalBytes - budgetBytes),
    observeOnly,
    caches: rows
  };
}

export interface MemoryEnforceResult {
  profile: MemoryProfile;
  budgetBytes: number;
  /** Marca baixa: alvo do despejo quando há pressão. */
  targetBytes: number;
  beforeBytes: number;
  afterBytes: number;
  overBytes: number;
  observeOnly: boolean;
  /** A fatia de idle acabou com pressão restante: continua no próximo idle. */
  deferred: boolean;
  evicted: { id: string; freedBytes: number }[];
}

const stats = {
  requests: 0,
  coalescedRequests: 0,
  enforceRuns: 0,
  deferredSlices: 0,
  totalEvictedBytes: 0
};

/** Contadores do governador (pedidos, despejos, bytes liberados medidos). */
export function memoryGovernorStats() {
  return { ...stats };
}

/**
 * O trabalhador do despejo: sob pressão (total acima do teto), despeja
 * caches derivados por prioridade (menor primeiro) até a marca baixa ou
 * não haver mais o que despejar com segurança. Um cache que falha ao
 * estimar/despejar nunca interrompe os demais nem o chamador: pressão de
 * memória não pode quebrar a pintura.
 *
 * NÃO chame isto de pintura/pen-up nem de quem cresce um cache: use
 * requestMemoryEnforce(), que agenda em idle. Chamada direta é para o
 * próprio agendador idle e para testes.
 */
export function enforceMemoryBudget(options?: { sliceMs?: number; now?: () => number }): MemoryEnforceResult {
  const before = memoryReport();
  const result: MemoryEnforceResult = {
    profile: before.profile,
    budgetBytes: before.budgetBytes,
    targetBytes: before.lowWatermarkBytes,
    beforeBytes: before.totalBytes,
    afterBytes: before.totalBytes,
    overBytes: before.overBytes,
    observeOnly,
    deferred: false,
    evicted: []
  };
  if (enforcing) return result;
  // Uma fatia pode cruzar o teto antes de atingir a marca baixa.
  const resume = deferredProfile === before.profile && before.totalBytes > result.targetBytes;
  deferredProfile = undefined;
  if (observeOnly || (!resume && before.overBytes <= 0) || !before.evictableBytes) return result;
  enforcing = true;
  stats.enforceRuns++;
  try {
    const now = options?.now ?? nowMs;
    const deadline = options?.sliceMs !== undefined ? now() + Math.max(0, options.sliceMs) : Infinity;
    const chunkBytes = options?.sliceMs !== undefined ? MEMORY_IDLE_CHUNK_BYTES : Infinity;
    let remaining = before.totalBytes - before.lowWatermarkBytes;
    const exhausted = new Set<GovernedCache>();
    const ordered = allCaches().filter(cache => !cache.observeOnly && cache.evict);
    while (remaining > 0) {
      const cache = ordered.find(candidate => !exhausted.has(candidate));
      if (!cache) break;
      if (now() >= deadline) {
        result.deferred = true;
        stats.deferredSlices++;
        break;
      }
      const bytesBefore = safeBytes(cache);
      if (bytesBefore <= 0) {
        exhausted.add(cache);
        continue;
      }
      const asked = Math.min(remaining, chunkBytes);
      try {
        cache.evict!(asked);
      } catch {
        // Cache quebrado é isolado: sem crédito, próximo da fila.
      }
      // Crédito pelo delta medido, não pelo retorno de evict().
      const freed = Math.min(bytesBefore, Math.max(0, bytesBefore - safeBytes(cache)));
      if (freed > 0) {
        remaining -= freed;
        stats.totalEvictedBytes += freed;
        const row = result.evicted.find(entry => entry.id === cache.id);
        if (row) row.freedBytes += freed;
        else result.evicted.push({ id: cache.id, freedBytes: freed });
      }
      // Liberou menos que o pedido (ou nada): este cache não tem mais o
      // que despejar nesta rodada, mesmo que sobre pressão.
      if (freed < asked) exhausted.add(cache);
    }
  } finally {
    enforcing = false;
  }
  const after = memoryReport();
  if (result.deferred && after.totalBytes > result.targetBytes && after.evictableBytes > 0) {
    deferredProfile = before.profile;
  } else result.deferred = false;
  result.afterBytes = after.totalBytes;
  result.overBytes = after.overBytes;
  return result;
}

const idleScheduler = createIdleSliceScheduler({
  quietMs: MEMORY_IDLE_QUIET_MS,
  timeoutMs: MEMORY_IDLE_TIMEOUT_MS,
  sliceMs: MEMORY_IDLE_SLICE_MS,
  maxDeferMs: MEMORY_IDLE_MAX_DEFER_MS,
  runSlice: sliceMs => enforceMemoryBudget({ sliceMs }).deferred
});

/**
 * Pede o despejo ao crescer um cache, sem despejar no meio da pintura nem
 * logo após o pen-up: coalesce pedidos e só despeja após um silêncio sem
 * pedidos novos, em idle. Barato o bastante para o caminho de pintura:
 * anota o instante e, no máximo, arma um timer.
 */
export function requestMemoryEnforce() {
  stats.requests++;
  if (idleScheduler.request()) stats.coalescedRequests++;
}

/** Cancela um despejo agendado ainda não executado (teardown/testes). */
export function cancelMemoryEnforce() {
  deferredProfile = undefined;
  idleScheduler.cancel();
}
