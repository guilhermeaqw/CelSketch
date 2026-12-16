import { useEffect, useRef } from 'react';
import { useHarmonyStore } from './store/useHarmonyStore';
import { matchesSave, saveProject, type SaveSnapshot } from './utils/projectSave';

export function useAutoSave() {
  const lastAutoSavedRef = useRef<SaveSnapshot | null>(null);
  const autoSaveEnabled = useHarmonyStore(s => s.autoSaveEnabled);
  const autoSaveIntervalSec = useHarmonyStore(s => s.autoSaveIntervalSec);
  const setLastAutoSaveTime = useHarmonyStore(s => s.setLastAutoSaveTime);

  useEffect(() => {
    if (!autoSaveEnabled) return;
    const ms = Math.max(5, autoSaveIntervalSec) * 1000;
    let busy = false;
    let pending: number | undefined;
    let disposed = false;
    const runIdleSave = () => {
      if (busy || pending !== undefined || !window.harmonyAPI) return;
      const state = useHarmonyStore.getState();
      if (state.showWelcome || !state.isDirty || state.isPlaying) return;
      if ((window as Window & { __celsketchDrawing?: boolean }).__celsketchDrawing) return;
      if (lastAutoSavedRef.current && matchesSave(lastAutoSavedRef.current, state)) return;

      const execute = async () => {
        pending = undefined;
        if (busy || disposed) return;
        const fresh = useHarmonyStore.getState();
        if (fresh.activeSceneId !== state.activeSceneId || !fresh.autoSaveEnabled || fresh.showWelcome || !fresh.isDirty || fresh.isPlaying || (window as Window & { __celsketchDrawing?: boolean }).__celsketchDrawing) return;
        busy = true;
        try {
          const res = await saveProject('auto');
          if (res.status === 'error') console.error('Auto-save error:', res.error);
          if (res.status === 'auto') {
            lastAutoSavedRef.current = res.snapshot;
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
        }
      };

      if (typeof window.requestIdleCallback === 'function') {
        pending = window.requestIdleCallback(execute, { timeout: 2000 });
      } else {
        execute();
      }
    };

    const id = window.setInterval(runIdleSave, ms);
    return () => {
      disposed = true;
      if (pending !== undefined) window.cancelIdleCallback?.(pending);
      window.clearInterval(id);
    };
  }, [autoSaveEnabled, autoSaveIntervalSec, setLastAutoSaveTime]);
}
