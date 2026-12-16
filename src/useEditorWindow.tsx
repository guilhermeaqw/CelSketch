import React, { useEffect } from 'react';
import { useHarmonyStore } from './store/useHarmonyStore';
import { referenceView } from './EditorStatus';

export function useEditorWindow(closeConfirmOpenRef:React.RefObject<boolean>,setCloseConfirmOpen:(open:boolean)=>void) {
  useEffect(() => {
    let closing = false;
    const hasEdits = () => {
      const s = useHarmonyStore.getState();
      return s.isDirty || s.openScenes.some(sc => sc.id !== s.activeSceneId && sc.isDirty);
    };
    const unsub = window.harmonyAPI?.onRequestClose?.(async () => {
      if (closing || closeConfirmOpenRef.current) return;
      if (hasEdits()) {
        setCloseConfirmOpen(true);
        return;
      }
      closing = true;
      try {
        const { flushRecording } = await import('./components/canvas/useTimelapseCapture');
        await flushRecording();
        // A scene may have changed while the queued frames were being written.
        if (hasEdits()) setCloseConfirmOpen(true);
        else await window.harmonyAPI?.confirmClose?.(false);
      } catch (error) {
        console.error(error);
        window.alert('Não foi possível concluir o fechamento. O editor continuará aberto.');
      } finally {
        closing = false;
      }
    });
    const unsubRefColor = window.harmonyAPI?.onRefColorPicked?.((hex) => {
      if (!hex) return;
      const st = useHarmonyStore.getState();
      st.setActiveColor(hex);
      st.pushRecentColor(hex);
    });
    const unsubRefBoard = window.harmonyAPI?.onRefBoardUpdated?.((json, scene) => {
      if (!json || !scene) return;
      try {
        const state = useHarmonyStore.getState();
        const active = scene === state.activeSceneId;
        const tab = state.openScenes.find(t => t.id === scene);
        if (!active && !tab) return;
        const parsed = JSON.parse(json);
        if (!parsed || typeof parsed !== 'object') return;
        const referenceBoard = {
            view: referenceView(active ? state.projectPath : tab?.path ?? null, parsed.view) ??
              (active ? state.referenceBoard : tab?.referenceBoard)?.view,
            items: Array.isArray(parsed.items) ? parsed.items : [],
            groups: Array.isArray(parsed.groups) ? parsed.groups : [],
            grayscale: Boolean(parsed.grayscale)
        };
        if (active) state.setReferenceBoard(referenceBoard, true);
        else useHarmonyStore.setState(s => ({
          openScenes: s.openScenes.map(t => t.id === scene ? { ...t, referenceBoard, isDirty: true } : t)
        }));
      } catch {
        // ignore malformed JSON
      }
    });
    return () => {
      if (unsub) unsub();
      if (unsubRefColor) unsubRefColor();
      if (unsubRefBoard) unsubRefBoard();
    };
  }, []);
}
