import { useState, useEffect } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';

export function useReferenceHost(standalone: boolean) {
  const [embedded, setEmbedded] = useState(() => !window.harmonyAPI?.refOpenPopout);
  useEffect(() => {
    if (standalone || embedded) return;
    // The editor's existing toggle mounts this component for each open/restore request.
    let cancelled = false;
    queueMicrotask(async () => {
      if (cancelled) return;
      try {
        const result = await window.harmonyAPI?.refOpenPopout?.();
        if (cancelled) return;
        if (result?.ok) useHarmonyStore.setState({ referenceWindowOpen: false });
        else setEmbedded(true);
      } catch {
        if (!cancelled) setEmbedded(true);
      }
    });
    return () => { cancelled = true; };
  }, [standalone, embedded]);

  return standalone || embedded;
}
