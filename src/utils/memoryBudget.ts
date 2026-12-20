import { globalEcoMode } from './renderQuality.ts';

// Orçamento de memória dos caches derivados: perfis, fatias por cache e
// constantes do despejo em idle. O registro/despejo em si fica em
// memoryGovernor.ts; este módulo é só números e o perfil vigente, para
// quem só precisa de uma fatia não arrastar o governador inteiro.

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

/** Marca baixa da histerese: despeja até esta fração do teto. */
export const MEMORY_LOW_WATERMARK_RATIO = 0.85;
/** Silêncio sem pedidos novos antes de despejar (pintura/pen-up adiam). */
export const MEMORY_IDLE_QUIET_MS = 250;
/** Teto de espera pelo idle depois do silêncio; ao estourar, despeja fatiado. */
export const MEMORY_IDLE_TIMEOUT_MS = 1500;
/** Orçamento de tempo de cada fatia de despejo em idle. */
export const MEMORY_IDLE_SLICE_MS = 8;
/** Teto de bytes pedidos por chamada de evict() numa fatia de idle. */
export const MEMORY_IDLE_CHUNK_BYTES = 16 * MIB;
/** Adiamento máximo quando o idle só vem por timeout (thread ocupada). */
export const MEMORY_IDLE_MAX_DEFER_MS = 10000;

let explicitProfile: MemoryProfile | null = null;

export function memoryProfile(): MemoryProfile {
  return explicitProfile ?? (globalEcoMode ? 'eco' : 'normal');
}

/** Fixa o perfil explicitamente; null volta a seguir o modo eco global. */
export function setExplicitMemoryProfile(profile: MemoryProfile | null) {
  explicitProfile = profile;
}

export function memoryBudgetBytes(profile: MemoryProfile = memoryProfile()) {
  return MEMORY_BUDGET_MIB[profile] * MIB;
}

export function memoryLowWatermarkBytes(profile: MemoryProfile = memoryProfile()) {
  return Math.floor(memoryBudgetBytes(profile) * MEMORY_LOW_WATERMARK_RATIO);
}

export function memorySliceBytes(id: MemorySliceId, profile: MemoryProfile = memoryProfile()) {
  return MEMORY_SLICES_MIB[profile][id] * MIB;
}

