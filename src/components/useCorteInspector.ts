import { useLayoutEffect, useState } from 'react';
import { preference, remember } from '../store/illustration';
import { useLayoutStore } from '../store/panelLayout';
import { useHarmonyStore } from '../store/useHarmonyStore';

const pinKey = 'corte.pinProperties';
const contextual = new Set(['text','paint','gradient','magicwand','enclosefill','liquify',
  'lasso','polylasso','rectselect','ellipseselect','star','polygon']);

export function useCorteInspector(enabled: boolean) {
  const tool = useHarmonyStore(s => enabled ? s.activeTool : undefined);
  const profile = useLayoutStore(s => s.active);
  const [pinned, setPinned] = useState(() => preference(pinKey, false));
  function pin(value: boolean) {
    setPinned(value);
    remember(pinKey, value);
  }

  // Keep temporary tool switches out of saved layouts and leave detached panels alone.
  useLayoutEffect(() => {
    if (!tool || profile) return;
    const { illustration, update } = useLayoutStore.getState();
    const pair = illustration.groups.find(g => g.side === 'right' && g.tabs.length === 2 &&
      g.tabs.includes('properties') && g.tabs.includes('navigator'));
    if (!pair || pair.tabs.some(t => illustration.hidden.includes(t))) return;
    const active = pinned || contextual.has(tool) ? 'properties' : 'navigator';
    if (pair.active !== active) {
      update('illustration', layout => ({ ...layout,
        groups: layout.groups.map(g => g === pair ? { ...g, active } : g)
      }), false);
    }
  }, [tool, profile, pinned]);
  return { pinned, pin };
}
