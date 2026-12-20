import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BoardStatus } from './boardDelivery';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { boardView, cachedBoardView, createBoardPersistence } from './boardPersistence';
import type { PersistedBoardState, RefItem, RefGroup } from './types';

export function useReferenceBoardSync(standalone: boolean, resetInteraction: () => void) {
  const activeSceneId = useHarmonyStore((s) => s.activeSceneId);
  const sceneReferenceBoard = useHarmonyStore((s) => s.referenceBoard);
  const [status,setStatus]=useState<BoardStatus>('idle');
  const persistence = useMemo(() => createBoardPersistence(standalone,setStatus), [standalone]);
  const [grayscaleBoard, setGrayscaleBoard] = useState(false);

  const [boardZoom, setBoardZoom] = useState(1);
  const [boardPan, setBoardPan] = useState({ x: 0, y: 0 });
  const [items, setItems] = useState<RefItem[]>([]);
  const [groups, setGroups] = useState<RefGroup[]>([]);
  const hydratedRef = useRef(false);
  const incomingRef = useRef<PersistedBoardState | null>(null);
  const lastSceneIdRef = useRef<string>(activeSceneId);
  const boardVersion = useRef(0);
  const remoteScene = useRef<string | undefined>(undefined);
  const renderVersion = boardVersion.current;
  const boardZoomRef = useRef<number>(boardZoom);
  const boardPanRef = useRef(boardPan);
  boardZoomRef.current = boardZoom;
  boardPanRef.current = boardPan;

  // Apply an incoming per-scene board snapshot without echoing back as a user edit
  const applyIncomingBoard = useCallback((parsed: PersistedBoardState | null) => {
    resetInteraction();
    boardVersion.current++;
    const nextItems = Array.isArray(parsed?.items)
      ? parsed!.items.filter((it) => !it.src || !it.src.startsWith('blob:'))
      : [];
    const nextGroups = Array.isArray(parsed?.groups) ? parsed!.groups : [];
    const nextGray = Boolean(parsed?.grayscale);
    const view = boardView(parsed?.view);
    boardZoomRef.current = view.zoom;
    boardPanRef.current = view.pan;
    setBoardZoom(view.zoom);
    setBoardPan(view.pan);
    setItems(nextItems);
    setGroups(nextGroups);
    setGrayscaleBoard(nextGray);
    const snapshot = { items: nextItems, groups: nextGroups, grayscale: nextGray, view };
    incomingRef.current = snapshot;
    persistence.accept(snapshot);
    hydratedRef.current = true;
  }, [resetInteraction, persistence]);

  useEffect(() => {
    if (standalone) return;
    const sceneChanged = lastSceneIdRef.current !== activeSceneId;
    if (sceneChanged) {
      persistence.leaveTab(lastSceneIdRef.current);
      lastSceneIdRef.current = activeSceneId;
    }
    const view = sceneReferenceBoard?.view ?? cachedBoardView(useHarmonyStore.getState().projectPath);
    const incomingJson = JSON.stringify({
      items: sceneReferenceBoard?.items || [],
      groups: sceneReferenceBoard?.groups || [],
      grayscale: Boolean(sceneReferenceBoard?.grayscale),
      view: boardView(view)
    });
    if (!sceneChanged && persistence.matches(incomingJson) && hydratedRef.current) return;
    applyIncomingBoard({ ...sceneReferenceBoard, view });
  }, [standalone, activeSceneId, sceneReferenceBoard, applyIncomingBoard, persistence]);

  // Standalone multi-monitor mode: hydrate from active scene via IPC & follow live scene switches!
  useEffect(() => {
    if (!standalone) return;
    let cancelled = false;
    window.harmonyAPI
      ?.refGetBoardState?.()
      .then((raw) => {
        if (cancelled) return;
        if (raw) {
          try {
            remoteScene.current = typeof raw === 'string' ? undefined : raw.scene;
            applyIncomingBoard(JSON.parse(typeof raw === 'string' ? raw : raw.json));
            return;
          } catch {
            // ignore corrupted JSON
          }
        }
        applyIncomingBoard({ items: [], groups: [], grayscale: false });
      })
      .catch(() => {
        if (!cancelled) applyIncomingBoard({ items: [], groups: [], grayscale: false });
      });

    const unsub = window.harmonyAPI?.onRefBoardUpdated?.((json, scene) => {
      // A live scene switch supersedes the initial asynchronous snapshot.
      cancelled = true;
      if (persistence.hasPending(scene)) return;
      try {
        persistence.flush();
        if (scene === remoteScene.current && persistence.matches(json)) return;
        const waiting=persistence.failedOrSending(scene);
        if(waiting && scene===remoteScene.current)return;
        const parsed = JSON.parse(waiting??json);
        remoteScene.current = scene;
        applyIncomingBoard(parsed);
      } catch {
        // Keep the current board on malformed IPC data.
      }
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [standalone, applyIncomingBoard, persistence]);

  // An earlier effect can replace the board between render and this effect.
  useEffect(() => {
    if (!hydratedRef.current || renderVersion !== boardVersion.current) return;
    const incoming = incomingRef.current;
    incomingRef.current = null;
    if (incoming && incoming.items === items && incoming.groups === groups &&
        incoming.grayscale === grayscaleBoard && incoming.view?.zoom === boardZoom &&
        incoming.view.pan === boardPan) return;
    persistence.queue(standalone ? remoteScene.current ?? '' : activeSceneId, {
      items, groups, grayscale: grayscaleBoard, view: { zoom: boardZoom, pan: boardPan }
    });
  }, [standalone, activeSceneId, items, groups, grayscaleBoard, boardZoom, boardPan, renderVersion, persistence]);

  useEffect(() => {
    if (standalone) window.addEventListener('beforeunload', persistence.beforeUnload);
    return () => {
      window.removeEventListener('beforeunload', persistence.beforeUnload);
      persistence.flush();
    };
  }, [standalone, persistence]);

  // A drag can outlive the render that started it. Send the most recent committed board.
  const current = useRef<() => Promise<void>>(async () => {});
  useLayoutEffect(() => {
    current.current = async () => {
      const state = useHarmonyStore.getState();
      if (renderVersion !== boardVersion.current || (!standalone && state.activeSceneId !== activeSceneId)) return;
      const ok=await persistence.sendToPopout({
        items, groups, grayscale: grayscaleBoard, view: { zoom: boardZoom, pan: boardPan }
      }, standalone ? remoteScene.current : activeSceneId);
      if(!ok)return;
      await window.harmonyAPI?.refOpenPopout?.();
      const latest = useHarmonyStore.getState();
      if (!standalone && latest.activeSceneId === activeSceneId && latest.referenceWindowOpen) {
        latest.toggleReferenceWindow();
      }
    };
  });
  const handlePopOutToMonitor = useCallback(() => current.current(), []);

  return {
    items, setItems, groups, setGroups, grayscaleBoard, setGrayscaleBoard,
    boardVersion, boardZoom, boardPan, boardZoomRef, boardPanRef,
    status, retry:persistence.retry, setBoardZoom, setBoardPan, handlePopOutToMonitor
  };
}
