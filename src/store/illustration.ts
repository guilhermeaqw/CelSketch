import { create } from 'zustand';
import { useHarmonyStore } from './useHarmonyStore';
import type { BrushPresetId } from '../types/harmony';

export type Workspace = 'animation' | 'illustration';
export function preference<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem('studio.' + key) || 'null') ?? fallback; }
  catch { return fallback; }
}
export function remember(key: string, value: unknown) {
  try { localStorage.setItem('studio.' + key, JSON.stringify(value)); } catch { /* Storage unavailable. */ }
}

const initial = preference<Workspace>('workspace', 'animation');
const panelState = () => {
  const { rightTab, notesPanelOpen } = useHarmonyStore.getState();
  return { rightTab, notesPanelOpen };
};
function restore(space: Workspace) {
  const fallback = { rightTab: space === 'illustration' ? 'colour' as const : 'properties' as const, notesPanelOpen: false };
  useHarmonyStore.setState(preference('panels.' + space, fallback));
}
if (initial === 'illustration' || preference('panels.animation', null)) restore(initial);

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
    set({ workspace: space });
    restore(space);
    remember('workspace', space);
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

