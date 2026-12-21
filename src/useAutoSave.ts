import { useEffect, useRef } from 'react';
import { useHarmonyStore } from './store/useHarmonyStore';
import { matchesSave, saveProject, type SaveSnapshot } from './utils/projectSave';
import { createDeferredWork } from './utils/deferredWork';

// O tick do intervalo só marca que o autosave venceu. O salvamento em si é
// trabalho adiado: espera quiet depois da última edição e uma fatia de
// idle, nunca roda com a caneta no papel e coalesce ticks/edições num
// único save do estado mais novo. Antes, tick durante o traço era
// descartado e o próximo save só vinha um intervalo inteiro depois.
export function useAutoSave() {
  const lastAutoSavedRef = useRef<SaveSnapshot | null>(null);
  const autoSaveEnabled = useHarmonyStore(s => s.autoSaveEnabled);
  const autoSaveIntervalSec = useHarmonyStore(s => s.autoSaveIntervalSec);
  const setLastAutoSaveTime = useHarmonyStore(s => s.setLastAutoSaveTime);

  useEffect(() => {
    if (!autoSaveEnabled) {
      lastAutoSavedRef.current = null;
      return;
    }
    const ms = Math.max(5, autoSaveIntervalSec) * 1000;
    let busy = false;
    let tickWhileBusy = false;
    let disposed = false;
    let dueScene: string | null = null;

    const deferred = createDeferredWork(() => { void attempt(); }, {
      quietMs: 600,
      maxWaitMs: 10000,
      idleTimeoutMs: 2000
    });

    async function attempt() {
      if (disposed || !window.harmonyAPI) return;
      const state = useHarmonyStore.getState();
      // Cena trocou desde o tick: o próximo tick cuida da cena nova, como
      // antes. Reproduzindo/welcome/sem edição: nada a salvar agora.
      if (state.activeSceneId !== dueScene || state.showWelcome || !state.isDirty) return;
      if (state.isPlaying) {
        deferred.schedule(5000);
        return;
      }
      if (lastAutoSavedRef.current && matchesSave(lastAutoSavedRef.current, state)) return;
      busy = true;
      try {
        const res = await saveProject('auto');
        if (res.status === 'error') console.error('Auto-save error:', res.error);
        if (res.status === 'auto' && !disposed) {
          const latest = useHarmonyStore.getState();
          if (latest.activeSceneId !== dueScene) return;
          lastAutoSavedRef.current = latest.isDirty ? res.snapshot : null;
          const now = new Date();
          const hh = String(now.getHours()).padStart(2, '0');
          const mm = String(now.getMinutes()).padStart(2, '0');
          const ss = String(now.getSeconds()).padStart(2, '0');
          setLastAutoSaveTime(res.savedToProject ? `${hh}:${mm}:${ss} (Salvo)` : `${hh}:${mm}:${ss}`);
        }
      } catch (err) {
        console.error('Auto-save error:', err);
      } finally {
        busy = false;
        if (tickWhileBusy && !disposed) {
          tickWhileBusy = false;
          tick();
        }
      }
    }

    const tick = () => {
      if (!window.harmonyAPI || deferred.pending()) return;
      // A conclusão reavalia a versão atual uma vez, sem polling durante o ZIP.
      if (busy) {
        tickWhileBusy = true;
        return;
      }
      const state = useHarmonyStore.getState();
      if (state.showWelcome || !state.isDirty) return;
      if (lastAutoSavedRef.current && matchesSave(lastAutoSavedRef.current, state)) return;
      dueScene = state.activeSceneId;
      deferred.schedule();
    };

    // Edição com save pendente empurra o quiet: o save sai no silêncio
    // depois do último traço, não colado num pen-up qualquer. O teto do
    // agendador garante que rajada longa não adia para sempre.
    const unsubscribe = useHarmonyStore.subscribe((next, prev) => {
      if (next.activeSceneId !== prev.activeSceneId || !next.isDirty || next.showWelcome) {
        lastAutoSavedRef.current = null;
        if (deferred.pending()) deferred.cancel();
      } else if (deferred.pending() && next.layers !== prev.layers) {
        deferred.schedule();
      }
    });

    const id = window.setInterval(tick, ms);
    return () => {
      disposed = true;
      unsubscribe();
      deferred.cancel();
      window.clearInterval(id);
    };
  }, [autoSaveEnabled, autoSaveIntervalSec, setLastAutoSaveTime]);
}
