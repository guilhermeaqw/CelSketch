import { create } from 'zustand';
import { createDeferredWork, type DeferredWork } from '../utils/deferredWork';
import { useHarmonyStore } from './useHarmonyStore';
import type { BrushPresetId } from '../types/harmony';

export type Workspace = 'animation' | 'illustration';
export function preference<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem('studio.' + key) || 'null') ?? fallback; }
  catch { return fallback; }
}
const pendingRemember = new Map<string, { work: DeferredWork; read: () => unknown }>();
export function remember(key: string, value: unknown) {
  // Uma escrita imediata aposenta qualquer escrita adiada da mesma chave,
  // para o valor velho nunca sobrescrever o novo no flush.
  pendingRemember.get(key)?.work.cancel();
  pendingRemember.delete(key);
  try { localStorage.setItem('studio.' + key, JSON.stringify(value)); } catch { /* Storage unavailable. */ }
}

// Sliders de nó/curva disparam dezenas de ticks por segundo e cada tick
// serializava o mapa inteiro no localStorage. rememberSoon coalesce a
// rajada: quiet de 250ms (mesmo ritmo das prefs do Harmony), teto de 1s
// num arraste contínuo, idle depois do quiet e nunca durante o traço.
// `read` é chamado só no flush, então grava sempre o estado mais novo.
export function rememberSoon(key: string, read: () => unknown) {
  let entry = pendingRemember.get(key);
  if (!entry) {
    const created: { work: DeferredWork; read: () => unknown } = {
      read,
      work: createDeferredWork(() => {
        pendingRemember.delete(key);
        remember(key, created.read());
      }, { quietMs: 250, maxWaitMs: 1000 })
    };
    entry = created;
    pendingRemember.set(key, entry);
  }
  entry.read = read;
  entry.work.schedule();
}
export function flushRemembered() {
  for (const entry of [...pendingRemember.values()]) entry.work.flush();
}
if (typeof window !== 'undefined') window.addEventListener?.('pagehide', flushRemembered);

const initial: Workspace = preference<string>('lastWorkspace','illustration')==='animation'?'animation':'illustration';
const panelState = () => {
  const { rightTab, notesPanelOpen } = useHarmonyStore.getState();
  return { rightTab, notesPanelOpen };
};
function restore(space: Workspace) {
  const fallback = { rightTab: space === 'illustration' ? 'colour' as const : 'properties' as const, notesPanelOpen: false };
  useHarmonyStore.setState(preference('panels.' + space, fallback));
}
restore(initial);

interface Studio {
  workspace: Workspace;
  switchWorkspace: (space: Workspace) => void;
  favorites: BrushPresetId[];
  pin: (id: BrushPresetId) => void;
}
export const useStudio = create<Studio>((set, get) => ({
  workspace: initial,
  switchWorkspace(space) {
    if (get().workspace === space) return;
    remember('panels.' + get().workspace, panelState());
    remember('lastWorkspace',space);
    set({ workspace: space });
    restore(space);
  },
  favorites: preference('favorites', []),
  pin(id) {
    const old = get().favorites;
    if (!old.includes(id) && old.length >= 6) return;
    const favorites = old.includes(id) ? old.filter(item => item !== id) : [...old, id];
    remember('favorites', favorites);
    set({ favorites });
  }
}));
useHarmonyStore.subscribe((next, prev) => {
  if (next.rightTab !== prev.rightTab || next.notesPanelOpen !== prev.notesPanelOpen)
    remember('panels.' + useStudio.getState().workspace, panelState());
});

