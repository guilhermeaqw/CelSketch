import { globalEcoMode } from './renderQuality.ts';

/**
 * Teto global de memória para caches DERIVADOS (reconstruíveis).
 * Nunca registra documento nem trabalho do usuário: só superfícies que podem
 * ser refeitas a partir do documento (imagem decodificada, filtro, checkpoint).
 *
 * Cada cache conhecido tem uma fatia (slice) do orçamento do perfil e as
 * fatias somam menos que o teto, deixando folga para documento e superfícies
 * de trabalho. O governador observa o total e, sob pressão (total > teto),
 * despeja do cache de menor prioridade para o maior até voltar ao teto.
 * Caches marcados observeOnly só aparecem no relatório, nunca são despejados.
 * O modo observação global desliga qualquer despejo (relatório apenas),
 * útil para medir antes de apertar um perfil.
 */
export type MemoryProfile = 'eco' | 'normal' | 'alto';
export type MemorySliceId = 'image' | 'filtered' | 'layerBitmaps' | 'playback' | 'preview' | 'bands' | 'brushTips';

const MIB = 1024 * 1024;

export const MEMORY_BUDGET_MIB: Record<MemoryProfile, number> = {
  eco: 320,
  normal: 640,
  alto: 768
};

// Fatias por cache derivado: teto próprio de cada cache. 'filtered'
// normal/alto mantém os 256 MiB históricos; 'layerBitmaps'/'playback'
// eco/normal mantêm os valores que bitmapBudget já usava; 'bands' reflete o
// orçamento que as bandas de composição já tinham (64 MiB, 32 no eco denso)
// e 'brushTips' troca os tetos por contagem das pontas de pincel por teto em
// bytes. Nenhuma fatia existente encolheu. As somas (eco 248, normal 696,
// alto 808 MiB) passam do teto do perfil no normal/alto de propósito: os
// caches não atingem o máximo ao mesmo tempo (playback cheio não usa bandas,
// por exemplo) e quem impõe o teto global é o despejo por prioridade abaixo,
// não a soma das fatias.
export const MEMORY_SLICES_MIB: Record<MemoryProfile, Record<MemorySliceId, number>> = {
  eco: { image: 24, filtered: 96, layerBitmaps: 32, playback: 48, preview: 8, bands: 32, brushTips: 8 },
  normal: { image: 48, filtered: 256, layerBitmaps: 96, playback: 200, preview: 16, bands: 64, brushTips: 16 },
  alto: { image: 64, filtered: 256, layerBitmaps: 128, playback: 256, preview: 24, bands: 64, brushTips: 16 }
};

let explicitProfile: MemoryProfile | null = null;
let observeOnly = false;
let enforcing = false;

export function memoryProfile(): MemoryProfile {
  return explicitProfile ?? (globalEcoMode ? 'eco' : 'normal');
}

/** Fixa o perfil (ex.: 'alto'); null volta a seguir o modo eco global. */
export function setMemoryProfile(profile: MemoryProfile | null) {
  explicitProfile = profile;
  return enforceMemoryBudget();
}

export function setMemoryGovernorObserveOnly(value: boolean) {
  observeOnly = value;
}

export function memoryGovernorObserveOnly() {
  return observeOnly;
}

export function memoryBudgetBytes(profile: MemoryProfile = memoryProfile()) {
  return MEMORY_BUDGET_MIB[profile] * MIB;
}

export function memorySliceBytes(id: MemorySliceId, profile: MemoryProfile = memoryProfile()) {
  return MEMORY_SLICES_MIB[profile][id] * MIB;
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

const caches = new Map<string, GovernedCache>();

export function registerGovernedCache(cache: GovernedCache) {
  caches.set(cache.id, cache);
  return () => {
    if (caches.get(cache.id) === cache) caches.delete(cache.id);
  };
}

function safeBytes(cache: GovernedCache) {
  try {
    const bytes = cache.estimateBytes();
    return Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  } catch {
    return 0;
  }
}

export interface MemoryReport {
  profile: MemoryProfile;
  budgetBytes: number;
  totalBytes: number;
  overBytes: number;
  observeOnly: boolean;
  caches: { id: string; priority: number; observeOnly: boolean; bytes: number }[];
}

export function memoryReport(): MemoryReport {
  const profile = memoryProfile();
  const budgetBytes = memoryBudgetBytes(profile);
  const rows = [...caches.values()]
    .map(cache => ({
      id: cache.id,
      priority: cache.priority,
      observeOnly: !!cache.observeOnly || !cache.evict,
      bytes: safeBytes(cache)
    }))
    .sort((a, b) => a.priority - b.priority);
  const totalBytes = rows.reduce((sum, row) => sum + row.bytes, 0);
  return {
    profile,
    budgetBytes,
    totalBytes,
    overBytes: Math.max(0, totalBytes - budgetBytes),
    observeOnly,
    caches: rows
  };
}

export interface MemoryEnforceResult {
  profile: MemoryProfile;
  budgetBytes: number;
  beforeBytes: number;
  afterBytes: number;
  overBytes: number;
  observeOnly: boolean;
  evicted: { id: string; freedBytes: number }[];
}

/**
 * Sob pressão, despeja caches derivados por prioridade (menor primeiro)
 * até o total caber no teto ou não haver mais o que despejar com segurança.
 * Um cache que falha ao estimar/despejar nunca interrompe os demais nem o
 * chamador: pressão de memória não pode quebrar a pintura.
 */
export function enforceMemoryBudget(): MemoryEnforceResult {
  const before = memoryReport();
  const result: MemoryEnforceResult = {
    profile: before.profile,
    budgetBytes: before.budgetBytes,
    beforeBytes: before.totalBytes,
    afterBytes: before.totalBytes,
    overBytes: before.overBytes,
    observeOnly,
    evicted: []
  };
  if (observeOnly || enforcing || before.overBytes <= 0) return result;
  enforcing = true;
  try {
    let over = before.overBytes;
    const ordered = [...caches.values()].sort((a, b) => a.priority - b.priority);
    for (const cache of ordered) {
      if (over <= 0) break;
      if (cache.observeOnly || !cache.evict) continue;
      let freed = 0;
      try {
        freed = cache.evict(over);
      } catch {
        freed = 0;
      }
      if (Number.isFinite(freed) && freed > 0) {
        result.evicted.push({ id: cache.id, freedBytes: freed });
        over -= freed;
      }
    }
  } finally {
    enforcing = false;
  }
  const after = memoryReport();
  result.afterBytes = after.totalBytes;
  result.overBytes = after.overBytes;
  return result;
}

let enforceScheduled = false;

/**
 * Pede o despejo ao crescer um cache, sem despejar no meio da pintura:
 * coalesce pedidos numa microtask, que roda quando a pilha síncrona atual
 * (pintura do palco, render do traço) termina. Assim nenhum cache é
 * despejado enquanto o chamador ainda segura a superfície recém-criada.
 */
export function requestMemoryEnforce() {
  if (enforceScheduled) return;
  enforceScheduled = true;
  const run = () => {
    enforceScheduled = false;
    enforceMemoryBudget();
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(run);
  else setTimeout(run, 0);
}
