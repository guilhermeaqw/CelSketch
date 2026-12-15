import {Checklist,Connections,InkSurface} from './reference/BoardTools';
import {droppedImageSources} from './droppedImageSources';
import { arrange, bounds } from './reference/layout';
import './reference/Reference.css';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ImagePlus, RotateCw } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { matchesShortcutCombo } from '../utils/shortcuts';
import { isTextEditingTarget } from '../utils/appUtils';
import {
  GROUP_COLORS,
  getNoteStyle,
  mapClientToMediaUV,
  type PersistedBoardState,
  type RefGroup,
  type RefItem
} from './reference/types';
import { RefGifCard } from './reference/RefGifCard';
import { RefVideoCard } from './reference/RefVideoCard';
import { RefToolbar } from './reference/RefToolbar';
import { RefGroupFrame } from './reference/RefGroupFrame';

export const ReferenceWindow: React.FC<{ standalone?: boolean }> = ({ standalone = false }) => {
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

  return standalone || embedded ? <ReferenceBoard standalone={standalone} /> : null;
};

function boardView(view?: PersistedBoardState['view']) {
  if (!view || !Number.isFinite(view.zoom) || !Number.isFinite(view.pan?.x) || !Number.isFinite(view.pan?.y)) {
    return { zoom: 1, pan: { x: 0, y: 0 } };
  }
  return { zoom: Math.max(.15, Math.min(6, view.zoom)), pan: { x: view.pan.x, y: view.pan.y } };
}

const ReferenceBoard: React.FC<{ standalone: boolean }> = ({ standalone }) => {
  const referenceWindowOpen = useHarmonyStore((s) => s.referenceWindowOpen);
  const toggleReferenceWindow = useHarmonyStore((s) => s.toggleReferenceWindow);
  const activeSceneId = useHarmonyStore((s) => s.activeSceneId);
  const projectName = useHarmonyStore((s) => s.projectName);
  const sceneReferenceBoard = useHarmonyStore((s) => s.referenceBoard);
  const setReferenceBoard = useHarmonyStore((s) => s.setReferenceBoard);
  const setActiveColor = useHarmonyStore((s) => s.setActiveColor);
  const pushRecentColor = useHarmonyStore((s) => s.pushRecentColor);

  const isVisible = standalone || referenceWindowOpen;

  const [winPos, setWinPos] = useState(() => ({
    x: Math.max(8, Math.round((window.innerWidth - 460) / 2)),
    y: Math.max(32, Math.round((window.innerHeight - 480) / 2))
  }));
  const [winSize, setWinSize] = useState({ w: 460, h: 480 });
  const [winOpacity, setWinOpacity] = useState(1);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [grayscaleBoard, setGrayscaleBoard] = useState(false);

  const [boardZoom, setBoardZoom] = useState(1);
  const [boardPan, setBoardPan] = useState({ x: 0, y: 0 });
  const [boardTool,setBoardTool]=useState<'select'|'draw'|'connect'>('select');
  const [linkFrom,setLinkFrom]=useState<string|null>(null);
  function chooseTool(t:typeof boardTool){
    setEditingNoteId(null);setDropperMode(false);setLinkFrom(null);setBoardTool(t);
    if(t==='connect')showToast('Clique na origem e no destino. Repita para remover a seta.');
    if(t==='draw')showToast('Arraste para desenhar · Esc para selecionar');
  }
  function removeItems(items:RefItem[],ids:Set<string>){
    return items.filter(it=>!ids.has(it.id)).map(it=>it.links?{...it,links:it.links.filter(id=>!ids.has(id))}:it);
  }
  const [items, setItems] = useState<RefItem[]>([]);
  const [groups, setGroups] = useState<RefGroup[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);

  const [dropperMode, setDropperMode] = useState(false);
  const [pickedHex, setPickedHex] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isDomFocused, setIsDomFocused] = useState(false);
  const [rHeld, setRHeld] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [marqueeBox, setMarqueeBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const [stepSignal, setStepSignal] = useState<{ id: string; delta: number; seq: number } | null>(null);
  const [togglePlaySignal, setTogglePlaySignal] = useState<{ id: string; seq: number } | null>(null);

  const isFocused = standalone || isHovered || isDomFocused;

  const boardRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickedTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const activeCleanupRef = useRef<(() => void) | null>(null);
  const internalClipboardRef = useRef<{ items: RefItem[]; groups: RefGroup[] } | null>(null);
  const hydratedRef = useRef(false);
  const incomingRef = useRef<PersistedBoardState | null>(null);
  const lastPushedJsonRef = useRef<string>('');
  const lastSceneIdRef = useRef<string>(activeSceneId);
  const boardVersion = useRef(0);
  const remoteScene = useRef<string | undefined>(undefined);
  const renderVersion = boardVersion.current;
  const pendingSaveRef = useRef<{ sceneId: string; payload: PersistedBoardState; saveView: () => void } | null>(null);
  const boardZoomRef = useRef<number>(boardZoom);
  const boardPanRef = useRef(boardPan);
  boardZoomRef.current = boardZoom;
  boardPanRef.current = boardPan;

  const itemsRef = useRef(items);
  const groupsRef = useRef(groups);
  const selectedIdsRef = useRef(selectedIds);
  itemsRef.current = items;
  groupsRef.current = groups;
  selectedIdsRef.current = selectedIds;

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 1600);
  }, []);

  const emitPickedColor = useCallback(
    (hex: string) => {
      if (standalone) {
        window.harmonyAPI?.refPickColor?.(hex);
      } else {
        setActiveColor(hex);
        pushRecentColor(hex);
      }
      setPickedHex(hex);
      if (pickedTimerRef.current) window.clearTimeout(pickedTimerRef.current);
      pickedTimerRef.current = window.setTimeout(() => setPickedHex(null), 1300);
    },
    [standalone, setActiveColor, pushRecentColor]
  );

  // Apply an incoming per-scene board snapshot without echoing back as a user edit
  const applyIncomingBoard = useCallback((parsed: PersistedBoardState | null) => {
    activeCleanupRef.current?.();
    setLinkFrom(null);setBoardTool("select");
    boardVersion.current++;
    pendingSaveRef.current = null;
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
    setSelectedIds([]);
    setEditingNoteId(null);
    setEditingGroupId(null);
    incomingRef.current = { items: nextItems, groups: nextGroups, grayscale: nextGray, view };
    lastPushedJsonRef.current = JSON.stringify(incomingRef.current);
    hydratedRef.current = true;
  }, []);

  // Embedded mode: bind 1:1 with the active scene's `referenceBoard` in Zustand (each .celsketch file has its own board!)
  useEffect(() => {
    if (standalone) return;
    const sceneChanged = lastSceneIdRef.current !== activeSceneId;
    // If user switched tabs before the short debounce fired, flush pending edits to the PREVIOUS scene tab!
    if (sceneChanged) {
      const pending = pendingSaveRef.current;
      if (pending && pending.sceneId === lastSceneIdRef.current) {
        pending.saveView();
        pendingSaveRef.current = null;
        useHarmonyStore.setState((s) => ({
          openScenes: s.openScenes.map((tab) =>
            tab.id === pending.sceneId ? { ...tab, referenceBoard: pending.payload, isDirty: true } : tab
          )
        }));
      }
      lastSceneIdRef.current = activeSceneId;
    }
    // Embedded mode bypasses App's IPC listener. Share its per-file viewport cache.
    const path = useHarmonyStore.getState().projectPath;
    let view = sceneReferenceBoard?.view;
    if (!view && path) {
      try { view = JSON.parse(localStorage.getItem('celsketch.reference.view:' + path) || 'null'); }
      catch { /* Use the default viewport for unreadable preferences. */ }
    }
    const incomingJson = JSON.stringify({
      items: sceneReferenceBoard?.items || [],
      groups: sceneReferenceBoard?.groups || [],
      grayscale: Boolean(sceneReferenceBoard?.grayscale),
      view: boardView(view)
    });
    // Always apply incoming board on scene switch so un-flushed local items from previous scene never leak into the new scene!
    if (!sceneChanged && incomingJson === lastPushedJsonRef.current && hydratedRef.current) return;
    applyIncomingBoard({ ...sceneReferenceBoard, view });
  }, [standalone, activeSceneId, sceneReferenceBoard, applyIncomingBoard]);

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
      const pending = pendingSaveRef.current;
      if (pending && pending.sceneId === scene) return;
      try {
        if (pending) {
          const outgoing = JSON.stringify(pending.payload);
          pendingSaveRef.current = null;
          if (outgoing !== lastPushedJsonRef.current) {
            void window.harmonyAPI?.refSetBoardState?.(outgoing, pending.sceneId).catch(console.error);
          }
        }
        if (scene === remoteScene.current && json === lastPushedJsonRef.current) return;
        remoteScene.current = scene;
        applyIncomingBoard(JSON.parse(json));
      } catch {
        // ignore
      }
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [standalone, applyIncomingBoard]);

  // Persist user edits back to the active scene's referenceBoard (deferring multi-MB JSON.stringify into the debounce so 60-120fps drag stays silky!)
  useEffect(() => {
    if (!hydratedRef.current || renderVersion !== boardVersion.current) return;
    const incoming = incomingRef.current;
    incomingRef.current = null;
    if (incoming && incoming.items === items && incoming.groups === groups &&
        incoming.grayscale === grayscaleBoard && incoming.view?.zoom === boardZoom &&
        incoming.view.pan === boardPan) return;
    const payload: PersistedBoardState = {
      items, groups, grayscale: grayscaleBoard, view: { zoom: boardZoom, pan: boardPan }
    };
    const targetSceneId = standalone ? remoteScene.current ?? '' : activeSceneId;
    const path = !standalone && useHarmonyStore.getState().projectPath;
    const saveView = () => {
      if (!path) return;
      try { localStorage.setItem('celsketch.reference.view:' + path, JSON.stringify(payload.view)); }
      catch { /* The tab still retains its viewport. */ }
    };
    pendingSaveRef.current = { sceneId: targetSceneId, payload, saveView };
    const t = window.setTimeout(() => {
      if (pendingSaveRef.current?.payload !== payload) return;
      pendingSaveRef.current = null;
      saveView();
      const json = JSON.stringify(payload);
      if (json === lastPushedJsonRef.current) return;
      lastPushedJsonRef.current = json;
      if (standalone) {
        window.harmonyAPI?.refSetBoardState?.(json, targetSceneId || undefined).catch(() => {});
      } else {
        if (useHarmonyStore.getState().activeSceneId === targetSceneId) {
          setReferenceBoard(payload, true);
          window.harmonyAPI?.refSetBoardState?.(json, targetSceneId).catch(() => {});
        } else {
          useHarmonyStore.setState((s) => ({
            openScenes: s.openScenes.map((tab) =>
              tab.id === targetSceneId ? { ...tab, referenceBoard: payload, isDirty: true } : tab
            )
          }));
        }
      }
    }, 140);
    return () => window.clearTimeout(t);
  }, [standalone, activeSceneId, items, groups, grayscaleBoard, boardZoom, boardPan, renderVersion, setReferenceBoard]);

  useEffect(() => {
    if (standalone || !isVisible || !isDomFocused) return;
    const onOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target?.closest('[data-ref-window]')) {
        if (document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-ref-window]')) {
          document.activeElement.blur();
        }
        setIsDomFocused(false);
        setEditingNoteId(null);
        setEditingGroupId(null);
      }
    };
    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => window.removeEventListener('pointerdown', onOutsidePointerDown, true);
  }, [standalone, isVisible, isDomFocused]);

  useEffect(() => {
    // Closing a native window does not necessarily unmount React.
    const flushBeforeClose = () => {
      const pending = pendingSaveRef.current;
      if (!pending) return;
      const json = JSON.stringify(pending.payload);
      if (json !== lastPushedJsonRef.current) {
        void window.harmonyAPI?.refSetBoardState?.(json, pending.sceneId || undefined).catch(() => {});
      }
    };
    if (standalone) window.addEventListener('beforeunload', flushBeforeClose);
    const onWinBlur = () => {
      setRHeld(false);
      setSpaceHeld(false);
    };
    const onWinResize = () => {
      if (standalone) return;
      setWinPos((p) => ({
        x: Math.max(8, Math.min(Math.max(8, window.innerWidth - 160), p.x)),
        y: Math.max(32, Math.min(Math.max(32, window.innerHeight - 90), p.y))
      }));
    };
    window.addEventListener('blur', onWinBlur);
    window.addEventListener('resize', onWinResize);
    return () => {
      window.removeEventListener('beforeunload', flushBeforeClose);
      window.removeEventListener('blur', onWinBlur);
      window.removeEventListener('resize', onWinResize);
      if (pickedTimerRef.current) window.clearTimeout(pickedTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      activeCleanupRef.current?.();
      // Flush any unsaved debounced edits immediately on close/unmount!
      const pending = pendingSaveRef.current;
      if (pending) {
        pendingSaveRef.current = null;
        pending.saveView();
        const json = JSON.stringify(pending.payload);
        if (json !== lastPushedJsonRef.current) {
          lastPushedJsonRef.current = json;
          if (standalone) {
            window.harmonyAPI?.refSetBoardState?.(json, pending.sceneId || undefined).catch(() => {});
          } else if (useHarmonyStore.getState().activeSceneId === pending.sceneId) {
            useHarmonyStore.getState().setReferenceBoard(pending.payload, true);
            window.harmonyAPI?.refSetBoardState?.(json, pending.sceneId).catch(() => {});
          } else {
            useHarmonyStore.setState((s) => ({
              openScenes: s.openScenes.map((tab) =>
                tab.id === pending.sceneId ? { ...tab, referenceBoard: pending.payload, isDirty: true } : tab
              )
            }));
          }
        }
      }
    };
  }, [standalone]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board || !isVisible) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = board.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const prevZ = boardZoomRef.current;
      const nextZ = Math.max(0.15, Math.min(6, prevZ * factor));
      const ratio = nextZ / prevZ;
      boardZoomRef.current = nextZ;
      setBoardZoom(nextZ);
      setBoardPan((p) => ({ x: mx - (mx - p.x) * ratio, y: my - (my - p.y) * ratio }));
    };
    board.addEventListener('wheel', onWheel, { passive: false });
    return () => board.removeEventListener('wheel', onWheel);
  }, [isVisible]);

  const getSpawnPos = useCallback((offsetIdx = 0) => {
    const rect = boardRef.current?.getBoundingClientRect();
    const z = boardZoomRef.current || 1;
    const p = boardPanRef.current;
    const cx = rect ? (rect.width / 2 - p.x) / z : 180;
    const cy = rect ? (rect.height / 2 - p.y) / z : 160;
    const off = (offsetIdx % 7) * 22;
    return { x: Math.round(cx - 110 + off), y: Math.round(cy - 90 + off) };
  }, []);

  const addMediaDataUrl = useCallback(
    (dataUrl: string, kind: 'image' | 'gif', name?: string, version = boardVersion.current) => {
      const img = new Image();
      img.onerror = () => {
        if (version === boardVersion.current) showToast('Não foi possível abrir a imagem');
      };
      img.onload = () => {
        if (version !== boardVersion.current) return;
        const maxDim = 300;
        const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
        const w = Math.max(64, Math.round(img.naturalWidth * scale));
        const h = Math.max(64, Math.round(img.naturalHeight * scale));
        setItems((prev) => {
          const pos = getSpawnPos(prev.length);
          const item: RefItem = {
            id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind,
            src: dataUrl,
            name,
            x: pos.x,
            y: pos.y,
            w,
            h
          };
          setSelectedIds([item.id]);
          return [...prev, item];
        });
      };
      img.src = dataUrl;
    },
    [getSpawnPos, showToast]
  );

  async function importDrop(data: DataTransfer) {
    const files = Array.from(data.files).filter(file => file.size &&
      (/^(image|video)\//.test(file.type) || /\.(gif|mp4|webm|mov|m4v)$/i.test(file.name)));
    if (files.length) return readFiles(files);
    const version = boardVersion.current;
    const sources = droppedImageSources(data);
    if (sources.length) showToast('Importando imagem…');
    for (const source of sources) {
      const src = /^data:/i.test(source) ? source :
        await window.harmonyAPI?.refImportImage?.(source).catch(() => null);
      if (version !== boardVersion.current) return;
      if (src) {
        addMediaDataUrl(src, /^data:image\/gif;/i.test(src) ? 'gif' : 'image', 'Imagem da web', version);
        showToast('Imagem recebida');
        return;
      }
    }
    showToast('Imagem indisponível. Tente copiar e colar com Ctrl+V.');
  }

  const addVideoSrc = useCallback(
    (src: string, name?: string) => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => {
        const vw = v.videoWidth || 320;
        const vh = v.videoHeight || 180;
        const maxDim = 340;
        const scale = Math.min(1, maxDim / Math.max(1, vw, vh));
        const w = Math.max(140, Math.round(vw * scale));
        const h = Math.max(96, Math.round(vh * scale));
        setItems((prev) => {
          const pos = getSpawnPos(prev.length);
          const item: RefItem = {
            id: `ref-vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'video',
            src,
            name,
            x: pos.x,
            y: pos.y,
            w,
            h
          };
          setSelectedIds([item.id]);
          return [...prev, item];
        });
      };
      v.onerror = () => showToast('Formato de vídeo não suportado');
      v.src = src;
    },
    [getSpawnPos, showToast]
  );

  const addTextNote = useCallback(
    (initialText = 'Nova nota de referência...\n(Duplo clique para editar)') => {
      setItems((prev) => {
        const pos = getSpawnPos(prev.length);
        const item: RefItem = {
          id: `ref-txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'text',
          text: initialText,
          noteColor: 'slate',
          fontSize: 13,
          x: pos.x,
          y: pos.y,
          w: 210,
          h: 110
        };
        setSelectedIds([item.id]);
        setEditingNoteId(item.id);
        return [...prev, item];
      });
    },
    [getSpawnPos]
  );

  const readFiles = useCallback(
    (files: FileList | File[]) => {
      for (const file of Array.from(files)) {
        const lower = (file.name || '').toLowerCase();
        const isVideo =
          file.type.startsWith('video/') ||
          lower.endsWith('.mp4') ||
          lower.endsWith('.webm') ||
          lower.endsWith('.mov') ||
          lower.endsWith('.m4v');
        const isGif = file.type === 'image/gif' || lower.endsWith('.gif');
        const isImage = file.type.startsWith('image/');

        if (isVideo) {
          if (file.size <= 14 * 1024 * 1024) {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') addVideoSrc(reader.result, file.name);
            };
            reader.readAsDataURL(file);
          } else {
            addVideoSrc(URL.createObjectURL(file), file.name);
            showToast('Vídeo acima de 14 MB · disponível apenas nesta sessão');
          }
        } else if (isGif) {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') addMediaDataUrl(reader.result, 'gif', file.name);
          };
          reader.readAsDataURL(file);
        } else if (isImage) {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') addMediaDataUrl(reader.result, 'image', file.name);
          };
          reader.readAsDataURL(file);
        }
      }
    },
    [addMediaDataUrl, addVideoSrc]
  );

  const groupSelected = useCallback(() => {
    const sel = selectedIdsRef.current;
    if (sel.length === 0) return;
    const newGroup: RefGroup = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: `Grupo ${groupsRef.current.length + 1}`,
      color: GROUP_COLORS[groupsRef.current.length % GROUP_COLORS.length]
    };
    const selSet = new Set(sel);
    setGroups((prev) => [...prev, newGroup]);
    setItems((prev) => prev.map((it) => (selSet.has(it.id) ? { ...it, groupId: newGroup.id } : it)));
    showToast(`Grupo criado (${sel.length} ${sel.length === 1 ? 'item' : 'itens'})`);
  }, [showToast]);

  const ungroupSelected = useCallback(() => {
    const selSet = new Set(selectedIdsRef.current);
    if (selSet.size === 0) return;
    const nextItems = itemsRef.current.map((it) => (selSet.has(it.id) ? { ...it, groupId: null } : it));
    const remainingGroupIds = new Set(nextItems.map((it) => it.groupId).filter(Boolean));
    setItems(nextItems);
    setGroups((prev) => prev.filter((g) => remainingGroupIds.has(g.id)));
    showToast('Itens desagrupados');
  }, [showToast]);

  const copySelectedItems = useCallback(() => {
    const selSet = new Set(selectedIdsRef.current);
    const chosen = itemsRef.current.filter((it) => selSet.has(it.id));
    if (chosen.length === 0) return;
    const usedGroupIds = new Set(chosen.map((it) => it.groupId).filter(Boolean));
    const chosenGroups = groupsRef.current.filter((g) => usedGroupIds.has(g.id));
    internalClipboardRef.current = {
      items: chosen.map((it) => ({ ...it })),
      groups: chosenGroups.map((g) => ({ ...g }))
    };
    showToast(`Copiado (${chosen.length} ${chosen.length === 1 ? 'item' : 'itens'})`);
  }, [showToast]);

  const pasteInternalItems = useCallback(() => {
    const clip = internalClipboardRef.current;
    if (!clip || clip.items.length === 0) return false;
    const groupIdMap = new Map<string, string>();
    const clonedGroups: RefGroup[] = clip.groups.map((g, idx) => {
      const nid = `grp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
      groupIdMap.set(g.id, nid);
      return { ...g, id: nid, name: `${g.name} (cópia)` };
    });
    const clonedItems: RefItem[] = clip.items.map((it, idx) => ({
      ...it,
      id: `ref-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      x: Math.round(it.x + 26),
      y: Math.round(it.y + 26),
      groupId: it.groupId ? groupIdMap.get(it.groupId) || null : null
    }));
    const ids=new Map(clip.items.map((it,i)=>[it.id,clonedItems[i].id]));
    for(const it of clonedItems)if(it.links)it.links=it.links.map(id=>ids.get(id)).filter((id):id is string=>!!id);
    internalClipboardRef.current = {
      items: clonedItems.map((it) => ({ ...it })),
      groups: clonedGroups.map((g) => ({ ...g }))
    };
    if (clonedGroups.length > 0) setGroups((prev) => [...prev, ...clonedGroups]);
    setItems((prev) => [...prev, ...clonedItems]);
    setSelectedIds(clonedItems.map((it) => it.id));
    showToast(`Colado (${clonedItems.length} ${clonedItems.length === 1 ? 'item' : 'itens'})`);
    return true;
  }, [showToast]);

  const fitItems = useCallback((cur: RefItem[]) => {
    const board = boardRef.current;
    if (!board || cur.length === 0) {
      setBoardZoom(1);
      setBoardPan({ x: 0, y: 0 });
      return;
    }
    const { minX, minY, maxX, maxY } = bounds(cur);
    const rect = board.getBoundingClientRect();
    const pad = 32;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const nextZ = Math.max(0.18, Math.min(2.5, Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh)));
    boardZoomRef.current = nextZ;
    setBoardZoom(nextZ);
    setBoardPan({
      x: (rect.width - bw * nextZ) / 2 - minX * nextZ,
      y: (rect.height - bh * nextZ) / 2 - minY * nextZ
    });
  }, []);

  const fitAllItems = useCallback(() => fitItems(itemsRef.current), [fitItems]);

  const autoPackGrid = useCallback(() => {
    const board = boardRef.current;
    if (!board || !itemsRef.current.length) return;
    const ids = selectedIdsRef.current;
    const next = arrange(itemsRef.current, ids, board.clientWidth / Math.max(1, board.clientHeight));
    setItems(next);
    const selection = new Set(ids);
    fitItems(ids.length > 1 ? next.filter(item => selection.has(item.id)) : next);
    showToast(ids.length > 1 ? 'Seleção organizada' : 'Referências organizadas');
  }, [fitItems, showToast]);

  useEffect(() => {
    if (!isVisible) return;
    const onPaste = (e: ClipboardEvent) => {
      if (isTextEditingTarget(e.target)) return;
      if (!standalone && !isFocused && itemsRef.current.length > 0) return;
      const cbItems = e.clipboardData?.items;
      const mediaFiles: File[] = [];
      if (cbItems) {
        for (const it of Array.from(cbItems)) {
          if (it.type.startsWith('image/') || it.type.startsWith('video/')) {
            const f = it.getAsFile();
            if (f) mediaFiles.push(f);
          }
        }
      }
      if (mediaFiles.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        readFiles(mediaFiles);
        return;
      }
      if (isFocused && internalClipboardRef.current && internalClipboardRef.current.items.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        pasteInternalItems();
        return;
      }
      const plainText = e.clipboardData?.getData('text/plain')?.trim();
      if (plainText && (standalone || isDomFocused)) {
        e.preventDefault();
        e.stopPropagation();
        addTextNote(plainText);
      }
    };
    window.addEventListener('paste', onPaste, { capture: true });
    return () => window.removeEventListener('paste', onPaste, { capture: true });
  }, [isVisible, standalone, isFocused, isDomFocused, readFiles, pasteInternalItems, addTextNote]);

  const flipActiveOrAll = useCallback(() => {
    const sel = selectedIdsRef.current;
    const targets = sel.length > 0 ? new Set(sel) : new Set(itemsRef.current.map((it) => it.id));
    if (targets.size === 0) return;
    setItems((prev) => prev.map((it) => (targets.has(it.id) ? { ...it, flipX: !it.flipX } : it)));
    showToast(sel.length > 0 ? 'Espelhado horizontalmente (F1)' : 'Referências espelhadas (F1)');
  }, [showToast]);

  const rotateSelectedBy = useCallback(
    (deltaDeg: number) => {
      const sel = selectedIdsRef.current;
      const targets = sel.length > 0 ? new Set(sel) : itemsRef.current.length === 1 ? new Set([itemsRef.current[0].id]) : null;
      if (!targets || targets.size === 0) return;
      let nextAngle = 0;
      setItems((prev) =>
        prev.map((it) => {
          if (!targets.has(it.id)) return it;
          const raw = ((it.rotation || 0) + deltaDeg) % 360;
          const norm = raw > 180 ? raw - 360 : raw <= -180 ? raw + 360 : raw;
          nextAngle = Math.round(norm);
          return { ...it, rotation: norm };
        })
      );
      showToast(`Rotação: ${nextAngle}°`);
    },
    [showToast]
  );

  const resetRotationSelected = useCallback(() => {
    const sel = selectedIdsRef.current;
    const targets = sel.length > 0 ? new Set(sel) : new Set(itemsRef.current.map((it) => it.id));
    if (targets.size === 0) return;
    setItems((prev) => prev.map((it) => (targets.has(it.id) ? { ...it, rotation: 0 } : it)));
    showToast('Rotação resetada (0°)');
  }, [showToast]);

  useEffect(() => {
    if (!isVisible || (!standalone && !isFocused)) {
      setRHeld(false);
      setSpaceHeld(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextEditingTarget(e.target)) return;
      if (standalone && matchesShortcutCombo(e, useHarmonyStore.getState().customShortcuts.toggle_ref)) {
        e.preventDefault();
        if (!e.repeat) void window.harmonyAPI?.refOpenPopout?.();
        return;
      }
      // Require focus (or standalone) BEFORE handling board shortcuts so passing cursor over Ref never hijacks canvas H/F1/Shift+R!
      if (!standalone && !isDomFocused) return;
      if(e.key==='Escape'){setBoardTool('select');setLinkFrom(null);setDropperMode(false);return}
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // CelSketch-matching F1 -> Flip Horizontal (also H as PureRef alias!)
      if (!ctrl && !e.altKey && (e.key === 'F1' || key === 'h')) {
        if (itemsRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          flipActiveOrAll();
        }
        return;
      }

      // CelSketch-matching R + Drag -> Free Rotate selected item(s); Shift+R -> Reset Rotation to 0°!
      if (!ctrl && !e.altKey && key === 'r') {
        if (e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          resetRotationSelected();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        setRHeld(true);
        return;
      }

      if (!ctrl && !e.altKey && e.code === 'BracketLeft') {
        e.preventDefault();
        e.stopPropagation();
        rotateSelectedBy(-15);
        return;
      }
      if (!ctrl && !e.altKey && e.code === 'BracketRight') {
        e.preventDefault();
        e.stopPropagation();
        rotateSelectedBy(15);
        return;
      }
      if (!ctrl && !e.altKey && key === 'i') {
        e.preventDefault();
        e.stopPropagation();
        setDropperMode((d) => !d);
        return;
      }
      if (!ctrl && !e.altKey && (key === '5' || key === 'f')) {
        e.preventDefault();
        e.stopPropagation();
        fitAllItems();
        return;
      }
      if (!ctrl && !e.altKey && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        e.stopPropagation();
        const nextZ = Math.min(6, boardZoomRef.current * 1.15);
        boardZoomRef.current = nextZ;
        setBoardZoom(nextZ);
        return;
      }
      if (!ctrl && !e.altKey && e.key === '-') {
        e.preventDefault();
        e.stopPropagation();
        const nextZ = Math.max(0.15, boardZoomRef.current * 0.87);
        boardZoomRef.current = nextZ;
        setBoardZoom(nextZ);
        return;
      }
      if (!ctrl && !e.altKey && e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          setSpaceHeld(true);
          if (selectedIdsRef.current.length === 1) {
            const active = itemsRef.current.find((it) => it.id === selectedIdsRef.current[0]);
            if (active && (active.kind === 'gif' || active.kind === 'video')) {
              setTogglePlaySignal({ id: active.id, seq: Date.now() });
            }
          }
        }
        return;
      }

      if (ctrl && key === 'c' && selectedIdsRef.current.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        copySelectedItems();
        return;
      }
      if (ctrl && key === 'g') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) ungroupSelected();
        else groupSelected();
        return;
      }
      if (ctrl && key === 'a') {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIds(itemsRef.current.map((it) => it.id));
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIdsRef.current.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        const delSet = new Set(selectedIdsRef.current);
        const nextItems = removeItems(itemsRef.current,delSet);
        const remGroups = new Set(nextItems.map((it) => it.groupId).filter(Boolean));
        setItems(nextItems);
        setGroups((prev) => prev.filter((g) => remGroups.has(g.id)));
        setSelectedIds([]);
        return;
      }
      if (!ctrl && (e.key === ',' || e.key === '.') && selectedIdsRef.current.length === 1) {
        const active = itemsRef.current.find((it) => it.id === selectedIdsRef.current[0]);
        if (active && (active.kind === 'gif' || active.kind === 'video')) {
          e.preventDefault();
          e.stopPropagation();
          setStepSignal({ id: active.id, delta: e.key === ',' ? -1 : 1, seq: Date.now() });
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'r') setRHeld(false);
      if (e.key === ' ') setSpaceHeld(false);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
    };
  }, [
    isVisible,
    standalone,
    isFocused,
    isDomFocused,
    copySelectedItems,
    groupSelected,
    ungroupSelected,
    fitAllItems,
    flipActiveOrAll,
    rotateSelectedBy,
    resetRotationSelected
  ]);

  const sampleFromRefImage = (item: RefItem, imgEl: HTMLImageElement, clientX: number, clientY: number) => {
    if (!imgEl.naturalWidth || !imgEl.naturalHeight) return;
    const z = boardZoomRef.current || 1;
    const uv = mapClientToMediaUV(
      imgEl,
      clientX,
      clientY,
      item.w * z,
      item.h * z,
      imgEl.naturalWidth,
      imgEl.naturalHeight,
      item.rotation || 0,
      Boolean(item.flipX)
    );
    if (!uv) return;
    const px = Math.max(0, Math.min(imgEl.naturalWidth - 1, Math.floor(uv.u * imgEl.naturalWidth)));
    const py = Math.max(0, Math.min(imgEl.naturalHeight - 1, Math.floor(uv.v * imgEl.naturalHeight)));
    const off = document.createElement('canvas');
    off.width = 1;
    off.height = 1;
    const ctx = off.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(imgEl, px, py, 1, 1, 0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    if (d[3] < 10) return;
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    emitPickedColor(`#${toHex(d[0])}${toHex(d[1])}${toHex(d[2])}`);
  };

  const handlePopOutToMonitor = async () => {
    const payload: PersistedBoardState = {
      items, groups, grayscale: grayscaleBoard, view: { zoom: boardZoom, pan: boardPan }
    };
    const json = JSON.stringify(payload);
    lastPushedJsonRef.current = json;
    if (!standalone) {
      setReferenceBoard(payload, false);
    }
    await window.harmonyAPI?.refSetBoardState?.(json, standalone ? remoteScene.current : activeSceneId);
    await window.harmonyAPI?.refOpenPopout?.();
    if (!standalone && referenceWindowOpen) toggleReferenceWindow();
  };

  const startWindowDrag = (e: React.PointerEvent) => {
    if (e.button !== 2 && (standalone || e.button !== 0)) return;
    e.preventDefault();
    const { pointerId, screenX, screenY } = e;
    const left = window.screenX, top = window.screenY;
    const handle = e.currentTarget;
    if (handle.hasPointerCapture(pointerId) === false && e.isTrusted) handle.setPointerCapture(pointerId);
    const startX = e.clientX,
      startY = e.clientY;
    const orig = { ...winPos };
    let poppedOut = false;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (standalone) {
        void window.harmonyAPI?.refMove?.(left + ev.screenX - screenX, top + ev.screenY - screenY);
        return;
      }
      if (
        !poppedOut &&
        window.harmonyAPI?.refOpenPopout &&
        (ev.clientX < -18 ||
          ev.clientX > window.innerWidth + 18 ||
          ev.clientY < -18 ||
          ev.clientY > window.innerHeight + 18)
      ) {
        poppedOut = true;
        onUp();
        handlePopOutToMonitor();
        return;
      }
      setWinPos({
        x: Math.max(0, Math.min(window.innerWidth - 120, orig.x + (ev.clientX - startX))),
        y: Math.max(30, Math.min(window.innerHeight - 80, orig.y + (ev.clientY - startY)))
      });
    };
    const onUp = () => {
      window.removeEventListener('blur', onUp);
      handle.removeEventListener('lostpointercapture', onUp);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      activeCleanupRef.current = null;
    };
    activeCleanupRef.current?.();
    activeCleanupRef.current = onUp;
    window.addEventListener('blur', onUp);
    handle.addEventListener('lostpointercapture', onUp);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startWindowResize = (e: React.PointerEvent) => {
    if (standalone || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX,
      startY = e.clientY;
    const orig = { ...winSize };
    const onMove = (ev: PointerEvent) => {
      setWinSize({
        w: Math.max(280, Math.min(window.innerWidth - 32, orig.w + (ev.clientX - startX))),
        h: Math.max(220, Math.min(window.innerHeight - 50, orig.h + (ev.clientY - startY)))
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      activeCleanupRef.current = null;
    };
    activeCleanupRef.current?.();
    activeCleanupRef.current = onUp;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleBoardPointerDown = (e: React.PointerEvent) => {
    const refHost = (e.currentTarget as HTMLElement).closest('[data-ref-window]') as HTMLElement | null;
    refHost?.focus();
    setEditingNoteId(null);
    setEditingGroupId(null);

    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      e.preventDefault();
      const startX = e.clientX,
        startY = e.clientY;
      const orig = { ...boardPanRef.current };
      const onMove = (ev: PointerEvent) =>
        setBoardPan({ x: orig.x + (ev.clientX - startX), y: orig.y + (ev.clientY - startY) });
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        activeCleanupRef.current = null;
      };
      activeCleanupRef.current?.();
      activeCleanupRef.current = onUp;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      return;
    }

    if (e.button === 0 && rHeld && selectedIdsRef.current.length > 0) {
      const target = itemsRef.current.find((it) => it.id === selectedIdsRef.current[0]);
      if (target) {
        startItemRotate(target, e, selectedIdsRef.current);
        return;
      }
    }

    if (e.button === 0 && !dropperMode) {
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (!e.shiftKey) setSelectedIds([]);
      const startClientX = e.clientX - rect.left;
      const startClientY = e.clientY - rect.top;
      const initialSel = e.shiftKey ? [...selectedIdsRef.current] : [];

      const onMove = (ev: PointerEvent) => {
        const curX = ev.clientX - rect.left;
        const curY = ev.clientY - rect.top;
        const rx = Math.min(startClientX, curX),
          ry = Math.min(startClientY, curY);
        const rw = Math.abs(curX - startClientX),
          rh = Math.abs(curY - startClientY);
        if (rw < 4 && rh < 4) return;
        setMarqueeBox({ x: rx, y: ry, w: rw, h: rh });
        const z = boardZoomRef.current || 1;
        const p = boardPanRef.current;
        const bx1 = (rx - p.x) / z,
          by1 = (ry - p.y) / z;
        const bx2 = (rx + rw - p.x) / z,
          by2 = (ry + rh - p.y) / z;
        const hits = itemsRef.current
          .filter((it) => it.x < bx2 && it.x + it.w > bx1 && it.y < by2 && it.y + it.h > by1)
          .map((it) => it.id);
        setSelectedIds(Array.from(new Set([...initialSel, ...hits])));
      };
      const onUp = () => {
        setMarqueeBox(null);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        activeCleanupRef.current = null;
      };
      activeCleanupRef.current?.();
      activeCleanupRef.current = onUp;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    }
  };

  const startItemsDrag = (targetIds: string[], e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const refHost = (e.currentTarget as HTMLElement).closest('[data-ref-window]') as HTMLElement | null;
    refHost?.focus();
    const startX = e.clientX,
      startY = e.clientY;
    const dragSet = new Set(targetIds);
    const origMap = new Map<string, { x: number; y: number }>();
    for (const it of itemsRef.current) {
      if (dragSet.has(it.id)) origMap.set(it.id, { x: it.x, y: it.y });
    }
    const onMove = (ev: PointerEvent) => {
      const z = boardZoomRef.current || 1;
      const dx = (ev.clientX - startX) / z;
      const dy = (ev.clientY - startY) / z;
      setItems((prev) =>
        prev.map((it) => {
          const orig = origMap.get(it.id);
          return orig ? { ...it, x: orig.x + dx, y: orig.y + dy } : it;
        })
      );
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      activeCleanupRef.current = null;
    };
    activeCleanupRef.current?.();
    activeCleanupRef.current = onUp;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startItemResize = (item: RefItem, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX,
      startY = e.clientY;
    const origW = item.w,
      origH = item.h;
    const ratio = origH / Math.max(1, origW);

    const onMove = (ev: PointerEvent) => {
      const z = boardZoomRef.current || 1;
      const dx = (ev.clientX - startX) / z;
      const dy = (ev.clientY - startY) / z;
      if (item.kind === 'text') {
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? { ...it, w: Math.max(120, Math.round(origW + dx)), h: Math.max(54, Math.round(origH + dy)) }
              : it
          )
        );
      } else {
        const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy / Math.max(0.1, ratio);
        const nextW = Math.max(48, origW + delta);
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, w: Math.round(nextW), h: Math.round(nextW * ratio) } : it
          )
        );
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      activeCleanupRef.current = null;
    };
    activeCleanupRef.current?.();
    activeCleanupRef.current = onUp;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startItemRotate = (anchorItem: RefItem, e: React.PointerEvent, targetIds?: string[]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const z = boardZoomRef.current || 1;
    const p = boardPanRef.current;
    const centerScreenX = rect.left + p.x + (anchorItem.x + anchorItem.w / 2) * z;
    const centerScreenY = rect.top + p.y + (anchorItem.y + anchorItem.h / 2) * z;
    const startAngle = Math.atan2(e.clientY - centerScreenY, e.clientX - centerScreenX);
    const ids = new Set(targetIds && targetIds.length > 0 ? targetIds : [anchorItem.id]);
    const origRot = new Map<string, number>();
    for (const it of itemsRef.current) {
      if (ids.has(it.id)) origRot.set(it.id, it.rotation || 0);
    }

    const onMove = (ev: PointerEvent) => {
      const curAngle = Math.atan2(ev.clientY - centerScreenY, ev.clientX - centerScreenX);
      const deltaDeg = ((curAngle - startAngle) * 180) / Math.PI;
      let displayDeg = 0;
      setItems((prev) =>
        prev.map((it) => {
          const base = origRot.get(it.id);
          if (base === undefined) return it;
          let next = base + deltaDeg;
          if (ev.shiftKey) next = Math.round(next / 15) * 15;
          next = ((next + 180) % 360 + 360) % 360 - 180;
          displayDeg = Math.round(next);
          return { ...it, rotation: next };
        })
      );
      showToast(`Rotação: ${displayDeg}°${ev.shiftKey ? ' (15°)' : ''}`);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      activeCleanupRef.current = null;
    };
    activeCleanupRef.current?.();
    activeCleanupRef.current = onUp;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (!isVisible) return null;

  const selectedSet = new Set(selectedIds);
  const selectedHasGrouped = items.some((it) => selectedSet.has(it.id) && it.groupId);
  const firstSelectedItem = selectedIds.length > 0 ? items.find((it) => it.id === selectedIds[0]) || null : null;
  const selectedRotation = firstSelectedItem ? firstSelectedItem.rotation || 0 : null;
  const singleSelectedText =
    selectedIds.length === 1 ? items.find((it) => it.id === selectedIds[0] && it.kind === 'text') || null : null;

  return (
    <div
      tabIndex={0}
      data-ref-window={isFocused ? 'active' : 'idle'}
      onPointerDownCapture={e => {
        if (e.button !== 2 || (e.target as Element).closest('.no-drag')) return;
        e.stopPropagation();
        startWindowDrag(e);
      }}
      onContextMenu={e => e.preventDefault()}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsDomFocused(true)}
      onBlur={() => setIsDomFocused(false)}
      style={
        standalone
          ? {
              width: '100vw',
              height: '100vh',
              background: 'var(--bg-panel)',
              border: isDragOver ? '2px dashed #3a86ff' : '1px solid #2b303c',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              outline: 'none'
            }
          : {
              position: 'fixed',
              left: winPos.x,
              top: winPos.y,
              width: winSize.w,
              height: winSize.h,
              zIndex: 900,
              opacity: winOpacity,
              background: 'var(--bg-panel)',
              border: isDragOver ? '2px dashed #3a86ff' : '1px solid #3c4252',
              borderRadius: 8,
              boxShadow: '0 14px 38px rgba(0,0,0,0.68)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              outline: 'none'
            }
      }
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        void importDrop(e.dataTransfer);
      }}
    >
      <RefToolbar
        boardTool={boardTool}
        onBoardTool={chooseTool}
        onChecklist={()=>{
          chooseTool('select');
          const id=crypto.randomUUID();
          setItems(prev=>[...prev,{id,kind:'checklist',...getSpawnPos(prev.length),w:230,h:155,tasks:[{text:'',done:false}]}]);
          setSelectedIds([id]);
        }}
        standalone={standalone}
        sceneName={standalone ? undefined : projectName}
        selectedCount={selectedIds.length}
        selectedHasGrouped={selectedHasGrouped}
        selectedRotation={selectedRotation}
        singleSelectedText={singleSelectedText}
        dropperMode={dropperMode}
        grayscaleBoard={grayscaleBoard}
        winOpacity={winOpacity}
        alwaysOnTop={alwaysOnTop}
        fileInputRef={fileInputRef}
        onStartWindowDrag={startWindowDrag}
        onReadFiles={readFiles}
        onAddTextNote={() => {chooseTool("select");addTextNote()}}
        onToggleDropper={() => {setBoardTool("select");setLinkFrom(null);setDropperMode(d=>!d)}}
        onToggleGrayscale={() => setGrayscaleBoard((g) => !g)}
        onGroupSelected={groupSelected}
        onUngroupSelected={ungroupSelected}
        onFlipSelected={flipActiveOrAll}
        onRotateSelected={rotateSelectedBy}
        onResetRotationSelected={resetRotationSelected}
        onDeleteSelected={() => {
          const del = new Set(selectedIds);
          const next = removeItems(items,del);
          const remGroups = new Set(next.map((it) => it.groupId).filter(Boolean));
          setItems(next);
          setGroups((prev) => prev.filter((g) => remGroups.has(g.id)));
          setSelectedIds([]);
        }}
        onAutoPackGrid={autoPackGrid}
        onFitAll={fitAllItems}
        onChangeOpacity={(v) => {
          setWinOpacity(v);
          if (standalone) window.harmonyAPI?.refSetWindowOpacity?.(v);
        }}
        onToggleAlwaysOnTop={() => {
          const next = !alwaysOnTop;
          setAlwaysOnTop(next);
          window.harmonyAPI?.refSetAlwaysOnTop?.(next);
        }}
        onPopOut={handlePopOutToMonitor}
        onCloseDocked={toggleReferenceWindow}
        onUpdateTextNote={(id, patch) =>
          setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)))
        }
      />

      {/* PureRef Infinite Canvas Board */}
      <div
        ref={boardRef}
        className="ref-board"
        data-grayscale={grayscaleBoard}
        onPointerDownCapture={e => {
          if(e.button===0&&boardTool==='connect'&&!spaceHeld){
            e.preventDefault();e.stopPropagation();
            const id=(e.target as Element).closest<HTMLElement>('[data-ref-item]')?.dataset.refItem;
            if(!id||linkFrom===id){setLinkFrom(null);setSelectedIds([]);return}
            if(!linkFrom){setLinkFrom(id);setSelectedIds([id]);return}
            setItems(prev=>prev.map(it=>it.id!==linkFrom?it:{...it,links:it.links?.includes(id)?it.links.filter(t=>t!==id):[...(it.links||[]),id]}));
            setLinkFrom(null);setSelectedIds([]);return;
          }
          if (e.button !== 1) return;
          e.stopPropagation();
          if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
          handleBoardPointerDown(e);
        }}
        onPointerDown={handleBoardPointerDown}
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          background: 'var(--bg-panel)',
          cursor: dropperMode ? 'crosshair' : rHeld ? 'alias' : spaceHeld ? 'grab' : 'default',
          touchAction: 'none'
        }}
      >
        {boardTool==='draw'&&!spaceHeld&&<InkSurface key={boardVersion.current} pan={boardPan} zoom={boardZoom}
          finish={it=>{setItems(p=>[...p,it]);setSelectedIds([])}}/>}
        {items.length === 0 && (
          <div className="ref-empty">
            <ImagePlus size={26} strokeWidth={1.5} />
            <strong>Arraste imagens, GIFs ou vídeos</strong>
            <span>Use Ctrl+V para colar ou clique em Adicionar.</span>
            <small>Espaço + arrastar para mover · F para enquadrar</small>
          </div>
        )}

        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `translate(${boardPan.x}px, ${boardPan.y}px) scale(${boardZoom})`,
            transformOrigin: '0 0'
          }}
        >
          <Connections items={items}/>
          {groups.map((grp) => {
            const members = items.filter((it) => it.groupId === grp.id);
            const allSelected = members.length > 0 && members.every((m) => selectedSet.has(m.id));
            return (
              <RefGroupFrame
                key={grp.id}
                group={grp}
                members={members}
                allSelected={allSelected}
                isEditing={editingGroupId === grp.id}
                onStartDrag={startItemsDrag}
                onSelectMembers={(memberIds, additive) =>
                  setSelectedIds(additive ? Array.from(new Set([...selectedIds, ...memberIds])) : memberIds)
                }
                onStartEdit={() => setEditingGroupId(grp.id)}
                onRename={(name) => setGroups((prev) => prev.map((g) => (g.id === grp.id ? { ...g, name } : g)))}
                onFinishEdit={() => setEditingGroupId(null)}
              />
            );
          })}

          {items.map((item) => {
            const isSel = selectedSet.has(item.id);
            const isEditingText = editingNoteId === item.id;
            const noteTheme = getNoteStyle(item.noteColor);

            return (
              <div
                key={item.id}
                data-ref-item={item.id}
                data-flipx={item.flipX ? 'true' : 'false'}
                data-rotation={Math.round(item.rotation || 0)}
                onPointerDown={(e) => {
                  if (spaceHeld) return; // let board handle Space+Drag pan
                  if (item.kind === 'image' && (dropperMode || e.altKey)) {
                    e.stopPropagation();
                    const imgEl = e.currentTarget.querySelector('img');
                    if (imgEl) sampleFromRefImage(item, imgEl, e.clientX, e.clientY);
                    return;
                  }
                  if ((item.kind === 'gif' || item.kind === 'video') && (dropperMode || e.altKey)) return;
                  if (isEditingText) {
                    e.stopPropagation();
                    return;
                  }

                  let nextDragIds: string[];
                  if (e.shiftKey) {
                    if (selectedSet.has(item.id)) {
                      setSelectedIds(selectedIds.filter((id) => id !== item.id));
                      return;
                    }
                    nextDragIds = [...selectedIds, item.id];
                    setSelectedIds(nextDragIds);
                  } else if (selectedSet.has(item.id)) {
                    nextDragIds = selectedIds;
                  } else if (item.groupId) {
                    nextDragIds = items.filter((it) => it.groupId === item.groupId).map((it) => it.id);
                    setSelectedIds(nextDragIds);
                  } else {
                    nextDragIds = [item.id];
                    setSelectedIds(nextDragIds);
                  }
                  if (rHeld) {
                    startItemRotate(item, e, nextDragIds);
                  } else {
                    startItemsDrag(nextDragIds, e);
                  }
                }}
                onDoubleClick={(e) => {
                  if (item.kind === 'text') {
                    e.stopPropagation();
                    setSelectedIds([item.id]);
                    setEditingNoteId(item.id);
                  }
                }}
                style={{
                  position: 'absolute',
                  left: item.x,
                  top: item.y,
                  width: item.w,
                  height: item.h,
                  transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
                  transformOrigin: 'center center',
                  outline: isSel ? '2px solid #3a86ff' : 'none',
                  outlineOffset: 1,
                  borderRadius: item.kind === 'text' ? 7 : 3,
                  cursor: dropperMode ? 'crosshair' : rHeld ? 'alias' : isEditingText ? 'text' : 'move',
                  touchAction: 'none',
                  userSelect: isEditingText ? 'text' : 'none'
                }}
              >
                {item.kind==='checklist'&&<Checklist item={item} change={next=>setItems(p=>p.map(it=>it.id===item.id?next:it))}/>}
                {item.kind==='drawing'&&<svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none" style={{transform:item.flipX?'scaleX(-1)':undefined}}>
                  <path d={item.ink} fill="none" stroke="#ff8368" strokeWidth={3*boardZoom} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>}
                {item.kind === 'image' && (
                  <img
                    src={item.src}
                    draggable={false}
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'block',
                      objectFit: 'contain',
                      transform: item.flipX ? 'scaleX(-1)' : 'none',
                      pointerEvents: 'none'
                    }}
                  />
                )}
                {item.kind === 'gif' && (
                  <RefGifCard
                    item={item}
                    isSelected={isSel}
                    dropperMode={dropperMode}
                    onSampleColor={emitPickedColor}
                    stepSignal={stepSignal}
                    togglePlaySignal={togglePlaySignal}
                  />
                )}
                {item.kind === 'video' && (
                  <RefVideoCard
                    item={item}
                    isSelected={isSel}
                    dropperMode={dropperMode}
                    onSampleColor={emitPickedColor}
                    stepSignal={stepSignal}
                    togglePlaySignal={togglePlaySignal}
                  />
                )}
                {item.kind === 'text' && (
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      background: noteTheme.bg,
                      border: `1px solid ${noteTheme.border}`,
                      borderRadius: 7,
                      padding: '8px 10px',
                      boxSizing: 'border-box',
                      color: noteTheme.text,
                      fontSize: item.fontSize || 13,
                      lineHeight: 1.4,
                      overflow: 'hidden',
                      boxShadow: '0 6px 16px rgba(0,0,0,0.35)'
                    }}
                  >
                    {isEditingText ? (
                      <textarea
                        autoFocus
                        value={item.text || ''}
                        onChange={(e) =>
                          setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, text: e.target.value } : it)))
                        }
                        onBlur={() => setEditingNoteId(null)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Escape') setEditingNoteId(null);
                        }}
                        style={{
                          width: '100%',
                          height: '100%',
                          background: 'transparent',
                          border: 'none',
                          color: noteTheme.text,
                          fontSize: item.fontSize || 13,
                          lineHeight: 1.4,
                          fontFamily: 'inherit',
                          resize: 'none',
                          outline: 'none'
                        }}
                      />
                    ) : (
                      <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{item.text || ''}</div>
                    )}
                  </div>
                )}

                {isSel && !dropperMode && !isEditingText && (
                  <>
                    {/* Top-Center Rotation Handle (drag to rotate freely, Shift = 15° snap, double-click = 0°) */}
                    <div
                      style={{
                        position: 'absolute',
                        left: '50%',
                        top: -12,
                        width: 1.5,
                        height: 11,
                        background: '#3a86ff',
                        transform: 'translateX(-50%)',
                        pointerEvents: 'none',
                        zIndex: 5
                      }}
                    />
                    <div
                      data-ref-rotate-handle="true"
                      onPointerDown={(e) => startItemRotate(item, e, selectedSet.has(item.id) ? selectedIds : [item.id])}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        resetRotationSelected();
                      }}
                      title="Arraste para rotacionar (Shift = 15° • Duplo clique = 0°)"
                      style={{
                        position: 'absolute',
                        left: '50%',
                        top: -27,
                        width: 18,
                        height: 18,
                        transform: 'translateX(-50%)',
                        background: '#1f2937',
                        border: '1.5px solid #60a5fa',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#e0f2fe',
                        cursor: 'grab',
                        touchAction: 'none',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.55)',
                        zIndex: 6
                      }}
                    >
                      <RotateCw size={10} />
                    </div>
                    <div
                      onPointerDown={(e) => startItemResize(item, e)}
                      title="Arraste para redimensionar"
                      style={{
                        position: 'absolute',
                        right: -5,
                        bottom: -5,
                        width: 11,
                        height: 11,
                        background: '#3a86ff',
                        border: '1.5px solid #fff',
                        borderRadius: 2,
                        cursor: 'nwse-resize',
                        touchAction: 'none',
                        zIndex: 5
                      }}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>

        {marqueeBox && (
          <div
            style={{
              position: 'absolute',
              left: marqueeBox.x,
              top: marqueeBox.y,
              width: marqueeBox.w,
              height: marqueeBox.h,
              background: 'rgba(58, 134, 255, 0.16)',
              border: '1px solid rgba(96, 165, 250, 0.9)',
              borderRadius: 2,
              pointerEvents: 'none',
              zIndex: 40
            }}
          />
        )}

        {pickedHex && (
          <div
            style={{
              position: 'absolute',
              left: 8,
              bottom: 8,
              background: 'rgba(20,22,28,0.94)',
              border: '1px solid #4b5563',
              borderRadius: 6,
              padding: '4px 8px',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              fontFamily: 'monospace',
              color: '#f3f4f6',
              pointerEvents: 'none',
              zIndex: 50
            }}
          >
            <span
              style={{
                width: 13,
                height: 13,
                borderRadius: 3,
                background: pickedHex,
                border: '1px solid #fff'
              }}
            />
            {pickedHex.toUpperCase()}
          </div>
        )}

        {statusToast && (
          <div
            style={{
              position: 'absolute',
              right: 12,
              bottom: 10,
              background: 'rgba(20, 23, 30, 0.92)',
              border: '1px solid #3c4252',
              borderRadius: 6,
              padding: '4px 9px',
              fontSize: 10.5,
              color: '#cbd5e1',
              pointerEvents: 'none',
              zIndex: 50
            }}
          >
            {statusToast}
          </div>
        )}

        {!standalone && (
          <div
            onPointerDown={startWindowResize}
            title="Redimensionar janela"
            style={{
              position: 'absolute',
              right: 0,
              bottom: 0,
              width: 14,
              height: 14,
              cursor: 'nwse-resize',
              background: 'linear-gradient(135deg, transparent 50%, #555c6e 50%)',
              touchAction: 'none'
            }}
          />
        )}
      </div>
    </div>
  );
};
