import { boardDelivery, type BoardStatus } from './boardDelivery';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { PersistedBoardState } from './types';

const viewKey = 'celsketch.reference.view:';

export function boardView(view?: PersistedBoardState['view']) {
  if (!view || !Number.isFinite(view.zoom) || !Number.isFinite(view.pan?.x) || !Number.isFinite(view.pan?.y)) {
    return { zoom: 1, pan: { x: 0, y: 0 } };
  }
  return { zoom: Math.max(.01, Math.min(12, view.zoom)), pan: { x: view.pan.x, y: view.pan.y } };
}

export function cachedBoardView(path: string | null) {
  if (!path) return;
  try {
    return boardView(JSON.parse(localStorage.getItem(viewKey + path) || 'null'));
  } catch {
    return boardView();
  }
}

interface PendingSave {
  sceneId: string;
  payload: PersistedBoardState;
  path: string | null;
}

function savePreviousTab({ sceneId, payload }: PendingSave) {
  useHarmonyStore.setState(s => ({
    openScenes: s.openScenes.map(tab =>
      tab.id === sceneId ? { ...tab, referenceBoard: payload, isDirty: true } : tab
    )
  }));
}

function saveViewport({ path, payload }: PendingSave) {
  if (!path) return;
  try {
    localStorage.setItem(viewKey + path, JSON.stringify(payload.view));
  } catch {
    // The tab retains its viewport if local storage is unavailable.
  }
}

// Each mounted board owns one pending edit. Capture its destination before the debounce.
export function createBoardPersistence(standalone: boolean, notify:(s:BoardStatus)=>void) {
  let closing=false;
  const delivery=boardDelivery(async (json,scene)=>{
    const bridge=window.harmonyAPI?.refSetBoardState;
    if(!bridge)return {ok:!standalone};
    return bridge(json,scene);
  }, status=>{
    notify(status);
    if(status==='failed')closing=false;
    if(status==='synced' && closing && !pending) {
      closing=false;
      window.harmonyAPI?.close();
    }
  });
  let pending: PendingSave | null = null;
  let lastJson = '';
  let timer: number | undefined;

  function clear() {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
    pending = null;
  }

  function flush() {
    const edit = pending;
    if (!edit) return;
    clear();
    saveViewport(edit);
    const json = JSON.stringify(edit.payload);
    if (json === lastJson) return;
    lastJson = json;
    if (!standalone) {
      const state = useHarmonyStore.getState();
      if (state.activeSceneId !== edit.sceneId) {
        savePreviousTab(edit);
        return;
      }
      state.setReferenceBoard(edit.payload, true);
    }
    void delivery.push(json,edit.sceneId);
  }

  return {
    flush,
    failedOrSending:delivery.pending,
    retry(){closing=false;flush();delivery.retry()},
    matches: (json: string) => lastJson === json,
    hasPending: (scene: string | undefined) => !!pending && pending.sceneId === scene,
    accept(payload: PersistedBoardState) {
      clear();
      lastJson = JSON.stringify(payload);
    },
    queue(sceneId: string, payload: PersistedBoardState) {
      clear();
      const path = standalone ? null : useHarmonyStore.getState().projectPath;
      const edit = { sceneId, payload, path };
      pending = edit;
      timer = window.setTimeout(() => {
        if (pending === edit) flush();
      }, 140);
    },
    leaveTab(sceneId: string) {
      if (!pending || pending.sceneId !== sceneId) return;
      const edit = pending;
      clear();
      saveViewport(edit);
      savePreviousTab(edit);
    },
    beforeUnload(event:BeforeUnloadEvent) {
      flush();
      if(!delivery.busy())return;
      event.preventDefault();
      event.returnValue=true;
      closing=true;
    },
    async sendToPopout(payload: PersistedBoardState, sceneId: string | undefined) {
      const json = JSON.stringify(payload);
      lastJson = json;
      if (!standalone) useHarmonyStore.getState().setReferenceBoard(payload, false);
      return delivery.push(json,sceneId);
    }
  };
}
