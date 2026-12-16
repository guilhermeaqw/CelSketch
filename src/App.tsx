import {openProject} from './utils/openProject';
import {watchImages} from './components/canvasImages';
import {copyLayer,pasteLayer,watchCopies} from './components/editorClipboard';
import {watchRecordings,recordingDefault} from './store/recordings';
import {NodeView} from './components/NodeView';
import {useCommandShortcuts} from './components/useCommandShortcuts';
import { switchBrush } from './store/useHarmonyStore';
import { RecentColors } from './components/RecentColors';
import { QuickBrush } from './components/QuickBrush';
import { EditorUpdateOffer } from './components/UpdateOffer';
import { useActivityClock } from './store/useActivityClock';
import { isWarmup } from './store/isWarmup';
import { registerRecovery, discardSceneRecovery } from './utils/projectSave';
import type { RecoveryEntry } from './types/harmony';
import type { LibraryAction } from '../electron/libraryAction';
import { useStudio } from './store/illustration';
import { IllustrationShelf } from './components/IllustrationShelf';
import { FocusBrushControls } from './components/FocusBrushControls';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import './DrawingChrome.css';
import { Maximize2, Plus, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { TitleBar } from './components/TitleBar';
import { captureMixerSample } from './components/editorSearch';
import { ToolsBar } from './components/ToolsBar';
import { WarmupGuide } from './components/WarmupGuide';
import { CanvasStage } from './components/CanvasStage';
import { PanelWorkspace } from './components/PanelWorkspace';
import { useLayoutStore } from './store/panelLayout';
import { ColorPanel, PropertiesPanel, BrushesPanel } from './components/RightPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { DockablePanel } from './components/DockablePanel';
import { useHarmonyStore } from './store/useHarmonyStore';
import { hasAnyBlockingModal } from './store/storeHelpers';
import { matchesShortcutCombo } from './utils/shortcuts';
import { isHistoryShortcut, isTextEditingTarget, decodeAudioBufferTrack } from './utils/appUtils';

import { matchesSave, saveProject, type SaveSnapshot } from './utils/projectSave';

export { isTextEditingTarget, decodeAudioBufferTrack };

// Lazy-load modals & overlays on demand so Editor startup is lean and instant!
const WelcomeScreen = lazy(() =>
  import('./components/WelcomeScreen').then((m) => ({ default: m.WelcomeScreen }))
);
const HsvModal = lazy(() =>
  import('./components/HsvModal').then((m) => ({ default: m.HsvModal }))
);
const LevelsModal = lazy(() =>
  import('./components/LevelsModal').then((m) => ({ default: m.LevelsModal }))
);
const BlurModal = lazy(() =>
  import('./components/BlurModal').then((m) => ({ default: m.BlurModal }))
);
const NavigatorPanel = lazy(() => import('./components/NavigatorPanel'));
const PostProcessModal = lazy(() =>
  import('./components/PostProcessModal').then((m) => ({ default: m.PostProcessModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const ReferenceWindow = lazy(() =>
  import('./components/ReferenceWindow').then((m) => ({ default: m.ReferenceWindow }))
);
const NotesChecklistPanel = lazy(() =>
  import('./components/NotesChecklistPanel').then((m) => ({ default: m.NotesChecklistPanel }))
);
const UnsavedCloseModal = lazy(() =>
  import('./components/UnsavedCloseModal').then((m) => ({ default: m.UnsavedCloseModal }))
);
const NewProjectModal = lazy(() =>
  import('./components/NewProjectModal').then((m) => ({ default: m.NewProjectModal }))
);

const LazyModalHost: React.FC<{ closeConfirmOpen: boolean; onCloseConfirm: () => void }> = ({
  closeConfirmOpen,
  onCloseConfirm
}) => {
  const {
    hsvModalOpen,
    levelsModalOpen,
    blurModalOpen,
    settingsModalOpen,
    newProjectModalOpen,
    exportModalOpen,
    referenceWindowOpen
  } = useHarmonyStore(
    useShallow((s) => ({
      hsvModalOpen: s.hsvModalOpen,
      levelsModalOpen: s.levelsModalOpen,
      blurModalOpen: s.blurModalOpen,
      settingsModalOpen: s.settingsModalOpen,
      newProjectModalOpen: s.newProjectModalOpen,
      exportModalOpen: s.exportModalOpen,
      referenceWindowOpen: s.referenceWindowOpen
    }))
  );

  return (
    <>
      {hsvModalOpen && <HsvModal />}
      {levelsModalOpen && <LevelsModal />}
      {blurModalOpen && <BlurModal />}
      {settingsModalOpen && <SettingsModal />}
      {newProjectModalOpen && <NewProjectModal />}
      {exportModalOpen && <ExportModal />}
      {referenceWindowOpen && <ReferenceWindow />}
      {closeConfirmOpen && <UnsavedCloseModal open={closeConfirmOpen} onClose={onCloseConfirm} />}
    </>
  );
};

const StatusBarFrame: React.FC = () => {
  const { fps, currentFrame } = useHarmonyStore(
    useShallow((s) => ({ fps: s.fps, currentFrame: s.currentFrame }))
  );
  return (
    <>
      <span>{fps} fps</span>
      <strong>Quadro {currentFrame}</strong>
    </>
  );
};

import { ToolWheel, type WheelOrigin } from './components/ToolWheel';

function referenceView(path: string | null, incoming?: unknown) {
  try {
    const key = 'celsketch.reference.view:' + path;
    const value = incoming ?? (path && JSON.parse(localStorage.getItem(key) || 'null'));
    if (!Number.isFinite(value?.zoom) || !Number.isFinite(value?.pan?.x) || !Number.isFinite(value?.pan?.y)) return;
    const view = {zoom: Math.min(6, Math.max(.15, value.zoom)), pan: {x: value.pan.x, y: value.pan.y}};
    if (path && incoming) localStorage.setItem(key, JSON.stringify(view));
    return view;
  } catch { return undefined; }
}

export const App: React.FC = () => {
  const [startingFromLibrary, setStartingFromLibrary] = useState(true);
  const startupStarted=React.useRef(false);
  useActivityClock();
  useEffect(watchCopies,[]);
  useEffect(watchImages,[]);
  React.useEffect(watchRecordings,[]);
  const warmup = useHarmonyStore(isWarmup);
  const workspace = useStudio(s => s.workspace);
  const pointer = React.useRef<{ x: number; y: number } | null>(null);
  const shortcutEditor=useCommandShortcuts();
  const [graphOpen,setGraphOpen]=useState(false);
  useEffect(()=>{
    const show=()=>setGraphOpen(true);
    window.addEventListener('celsketch:layer-graph',show);
    return ()=>window.removeEventListener('celsketch:layer-graph',show);
  },[]);
  const [wheelOrigin,setWheelOrigin] = useState<WheelOrigin | null>(null);
  useEffect(() => {
    const track = (e: PointerEvent) => {
      if (e.isPrimary) pointer.current = { x:e.clientX, y:e.clientY };
    };
    const leave = (e: PointerEvent) => {
      if (e.isPrimary && !e.relatedTarget) pointer.current = null;
    };
    window.addEventListener('pointermove',track,true);
    window.addEventListener('pointerout',leave,true);
    return () => {
      window.removeEventListener('pointermove',track,true);
      window.removeEventListener('pointerout',leave,true);
    };
  }, []);
  const [actionsHost,setActionsHost] = React.useState<HTMLDivElement|null>(null);
  const sceneStrip = React.useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [recoveries, setRecoveries] = useState<RecoveryEntry[]>([]);
  const [recovering, setRecovering] = useState(false);
  const recoveryOffer = recoveries[0];
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const closeConfirmOpenRef = React.useRef(false);
  closeConfirmOpenRef.current = closeConfirmOpen;
  const savingRef = React.useRef(false);
  const lastAutoSavedRef = React.useRef<SaveSnapshot | null>(null);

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

  const {
    showWelcome,
    openScenes,
    activeSceneId,
    isDirty,
    switchSceneTab,
    closeSceneTab,
    activeTool,
    activeLayerName,
    lastAutoSaveTime,
    autoSaveEnabled,
    autoSaveIntervalSec,
    setLastAutoSaveTime,
    notesPanelOpen,
    toggleNotesPanel
  } = useHarmonyStore(
    useShallow((s) => ({
      showWelcome: s.showWelcome,
      openScenes: s.openScenes,
      activeSceneId: s.activeSceneId,
      isDirty: s.isDirty,
      switchSceneTab: s.switchSceneTab,
      closeSceneTab: s.closeSceneTab,
      activeTool: s.activeTool,
      activeLayerName: s.layers.find(layer => layer.id === s.activeLayerId)?.name,
      lastAutoSaveTime: s.lastAutoSaveTime,
      autoSaveEnabled: s.autoSaveEnabled,
      autoSaveIntervalSec: s.autoSaveIntervalSec,
      setLastAutoSaveTime: s.setLastAutoSaveTime,
      notesPanelOpen: s.notesPanelOpen,
      toggleNotesPanel: s.toggleNotesPanel
    }))
  );

  React.useLayoutEffect(() => {
    const strip = sceneStrip.current;
    const active = strip?.querySelector<HTMLElement>('.panel-tab.active');
    if (!strip || !active || focused) return;

    const position = () => {
      strip.style.setProperty('--scene-x', active.offsetLeft + 'px');
      strip.style.setProperty('--scene-width', active.offsetWidth + 'px');
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(strip);
    strip.querySelectorAll('.panel-tab').forEach(tab => observer.observe(tab));
    return () => observer.disconnect();
  }, [activeSceneId, focused, openScenes.length, showWelcome]);

  const referencePath = useHarmonyStore(s => s.projectPath);
  // Switch the native placement and board together, including the first save of a new tab.
  useEffect(() => {
    if (showWelcome) return;
    const board = useHarmonyStore.getState().referenceBoard;
    window.harmonyAPI?.refSetBoardState?.(
      JSON.stringify({
        items: board?.items || [],
        groups: board?.groups || [],
        grayscale: Boolean(board?.grayscale),
        view: referenceView(referencePath, board?.view)
      }), activeSceneId, referencePath
    ).catch(() => {});
  }, [activeSceneId, referencePath, showWelcome]);

  // Open project helper (handles Explorer double-click + saved audio reload)
  const openProjectPathDirectly = async (filePath: string) => {
    if (!window.harmonyAPI) return;
    try {
      const res = await window.harmonyAPI.openProjectByPath(filePath);
      if (res.error) throw new Error(res.error);
      if (res.canceled || (!res.content && !res.bytes) || !res.filePath) return;
      const parsed = await openProject(res);
      const st = useHarmonyStore.getState();
      const loaded = st.loadProjectData(parsed, res.filePath);
      if (!loaded.wasAlreadyOpen && parsed.audioTrackPath && window.harmonyAPI.readAudioByPath) {
        const audioRes = await window.harmonyAPI.readAudioByPath(parsed.audioTrackPath);
        if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
          const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
          if (track) {
            useHarmonyStore.getState().attachLoadedAudio(loaded.sceneId, track);
          }
        }
      }
      try {
        const raw = localStorage.getItem('celsketch_recent_projects');
        const list: string[] = raw ? JSON.parse(raw) : [];
        const updated = [res.filePath, ...list.filter((p) => p !== res.filePath)].slice(0, 12);
        localStorage.setItem('celsketch_recent_projects', JSON.stringify(updated));
      } catch {
        // ignore
      }
    } catch (err) {
      console.error('Failed to open project file:', err);
      window.alert('Não foi possível abrir o projeto. Confira se o arquivo ainda está disponível.');
    }
  };

  // Startup: handle OS file association launch + second-instance + crash recovery check
  useEffect(() => {
    let active = true;
    const api = window.harmonyAPI;
    if (!api) {setStartingFromLibrary(false);return}

    const performAction = (action: LibraryAction|null) => {
      const state = useHarmonyStore.getState();
      if (action && typeof action === 'object') {
        if (action.workspace === 'animation' || action.workspace === 'illustration') {
          if (useStudio.getState().workspace !== action.workspace) useLayoutStore.getState().select(action.workspace);
        }
        state.createNewScene(action.name, action.width, action.height, action.fps, action.frames,action.infiniteCanvas,action.dpi);
        if(recordingDefault()) useHarmonyStore.setState({timelapseRecording:true});
      }
      if (action === 'new') state.setNewProjectModalOpen(true);
      if (action === 'warmup') state.createWarmupScene();
    };
    const unsubAction = api.onLibraryAction?.(performAction);
    // Both IPC requests consume a one-shot value. Keep the internal welcome
    // screen unmounted until the OS/launcher file has actually opened.
    if(!startupStarted.current){
      startupStarted.current=true;
      void Promise.allSettled([
        api.takeLibraryAction?.().then(performAction),
        api.getLaunchFile?.().then(file=>file?openProjectPathDirectly(file):undefined)
      ]).finally(()=>setStartingFromLibrary(false));
    }

    const unsubOpen = api.onOpenExternalFile?.((fp) => {
      if (fp) openProjectPathDirectly(fp);
    });

    api.listRecoveries?.().then(entries => {
      if (active) setRecoveries(entries);
    }).catch(console.error);

    return () => {
      active = false;
      unsubOpen?.();
      unsubAction?.();
    };
  }, []);

  // Smart Non-Blocking Auto-Save: skips during drawing/playback/unchanged state, packs compact ZIP on idle!
  useEffect(() => {
    if (!autoSaveEnabled) return;
    const ms = Math.max(5, autoSaveIntervalSec) * 1000;
    let busy = false;
    const runIdleSave = () => {
      if (busy || !window.harmonyAPI) return;
      const state = useHarmonyStore.getState();
      if (state.showWelcome || !state.isDirty || state.isPlaying) return;
      if ((window as any).__celsketchDrawing) return;
      if (lastAutoSavedRef.current && matchesSave(lastAutoSavedRef.current, state)) return;

      const execute = async () => {
        if (busy) return;
        const fresh = useHarmonyStore.getState();
        if (fresh.showWelcome || !fresh.isDirty || fresh.isPlaying || (window as any).__celsketchDrawing) return;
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

      const ric = (window as any).requestIdleCallback;
      if (typeof ric === 'function') {
        ric(() => {
          execute();
        }, { timeout: 2000 });
      } else {
        execute();
      }
    };

    const id = window.setInterval(runIdleSave, ms);
    return () => window.clearInterval(id);
  }, [autoSaveEnabled, autoSaveIntervalSec, setLastAutoSaveTime]);

  // Global Keyboard Shortcuts (reads live store state via getState() — zero stale closures!)
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if(document.querySelector('dialog.rec-studio[open]')) return;
      const s = useHarmonyStore.getState();
      if (s.showWelcome || hasAnyBlockingModal(s) || closeConfirmOpenRef.current) {
        return;
      }
      const history = isHistoryShortcut(e);
      if (isTextEditingTarget(e.target) && !(history && e.target instanceof HTMLSelectElement)) return;
      if (matchesShortcutCombo(e,s.customShortcuts.tool_wheel)) {
        e.preventDefault();
        if (!e.repeat) setWheelOrigin({
          ...(pointer.current ?? { x:window.innerWidth/2, y:window.innerHeight/2 }),
          heldKey: { code:e.code, key:e.key.toLowerCase(), cursor:()=>pointer.current }
        });
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        let handledCtrl = true;
        if (history) {
          if (e.defaultPrevented) return;
          e.preventDefault();
          if (e.shiftKey) s.redo();
          else s.undo();
        } else if (k === 'y') {
          if (e.repeat) return;
          e.preventDefault();
          s.toggleGrayscaleMode();
        } else if (k === 'u') {
          if (e.repeat) return;
          e.preventDefault();
          s.setHsvModalOpen(true);
        } else if (k === 'l') {
          if (e.repeat) return;
          e.preventDefault();
          s.setLevelsModalOpen(true);
        } else if (k === 'b' && e.shiftKey) {
          if (e.repeat) return;
          e.preventDefault();
          s.setBlurModalOpen(true);
        } else if (k === 'i' && e.shiftKey) {
          if (e.repeat) return;
          e.preventDefault();
          s.requestInvertSelection();
        } else if (k === 'n') {
          if (e.repeat) return;
          e.preventDefault();
          s.setNewProjectModalOpen(true);
        } else if (k === 'r') {
          if (e.repeat) return;
          e.preventDefault();
          s.addLayer();
        } else if (k === 'e' && !e.shiftKey && !e.altKey) {
          if (e.repeat) return;
          e.preventDefault();
          const selDrawing = s.layers.filter(
            (l) => s.selectedLayerIds.includes(l.id) && l.type === 'drawing' && !l.locked
          );
          if (selDrawing.length >= 2) {
            s.mergeSelectedLayers();
          } else {
            s.mergeLayerDown(s.activeLayerId);
          }
        } else if (k === 'g' && e.altKey) {
          if (e.repeat) return;
          e.preventDefault();
          s.toggleLayerClippingMask(s.activeLayerId);
        } else if (k === 'o') {
          if (e.repeat) return;
          e.preventDefault();
          if (!window.harmonyAPI) return;
          try {
            const res = await window.harmonyAPI.openProject();
            if (!res.canceled && (res.content || res.bytes) && res.filePath) {
              const parsed = await openProject(res);
              const loaded = useHarmonyStore.getState().loadProjectData(parsed, res.filePath);
              try {
                const raw = localStorage.getItem('celsketch_recent_projects');
                const list: string[] = raw ? JSON.parse(raw) : [];
                const updated = [res.filePath, ...list.filter((p) => p !== res.filePath)].slice(0, 12);
                localStorage.setItem('celsketch_recent_projects', JSON.stringify(updated));
              } catch {
                // ignore storage errors
              }
              if (!loaded.wasAlreadyOpen && parsed.audioTrackPath && window.harmonyAPI.readAudioByPath) {
                const audioRes = await window.harmonyAPI.readAudioByPath(parsed.audioTrackPath);
                if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
                  const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
                  if (track) {
                    useHarmonyStore.getState().attachLoadedAudio(loaded.sceneId, track);
                  }
                }
              }
            }
          } catch (err) {
            console.error('Open failed:', err);
          }
        } else if (k === 'c') {
          e.preventDefault();
          copyLayer();
        } else if (k === 'v') {
          // Let ReferenceWindow receive native clipboard image paste when focused/hovered!
          const targetEl = e.target instanceof HTMLElement ? e.target : null;
          const insideRef = Boolean(targetEl?.closest('[data-ref-window]'));
          const refHovered = Boolean(document.querySelector('[data-ref-window="active"]'));
          if (insideRef || refHovered) return;
          e.preventDefault();
          try { await pasteLayer(); } catch { window.alert('Não foi possível colar a imagem.'); }
        } else if (k === '=' || k === '+') {
          e.preventDefault();
          s.setZoom(s.zoom * 1.15);
        } else if (k === '-') {
          e.preventDefault();
          s.setZoom(s.zoom * 0.85);
        } else if (k === '0') {
          e.preventDefault();
          s.resetView();
        } else if (k === 's') {
          if (e.repeat || savingRef.current) return;
          e.preventDefault();
          if (!window.harmonyAPI) return;
          savingRef.current = true;
          try {
            const result = await saveProject(e.shiftKey ? 'saveAs' : 'save');
            if (result.status === 'error') window.alert('Erro ao salvar projeto: ' + result.error);
          } catch (err) {
            console.error('Save failed:', err);
          } finally {
            savingRef.current = false;
          }
        } else {
          handledCtrl = false;
        }
        if (handledCtrl) return;
      }

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (e.defaultPrevented || e.target instanceof HTMLInputElement) return;
        const forward = e.key === 'ArrowRight';
        if (warmup) {
          e.preventDefault();
          s.setCurrentFrame(s.currentFrame + (forward ? 1 : -1));
        } else if (!focused && !useLayoutStore.getState()[workspace].hidden.includes('timeline')) {
          e.preventDefault();
          if (e.altKey) forward ? s.jumpToNextDrawing() : s.jumpToPrevDrawing();
          else forward ? s.nextFrame() : s.prevFrame();
        }
        return;
      }

      // Customizable shortcuts (Settings -> Atalhos)
      const sc = s.customShortcuts;
      if (matchesShortcutCombo(e, sc.mixer_sample)) {
        if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open],[aria-modal="true"],[role="dialog"]')) return;
        e.preventDefault();
        if (!e.repeat) captureMixerSample();
        return;
      }
      if (matchesShortcutCombo(e, sc.drawing_focus)) {
        e.preventDefault();
        if (!e.repeat) setFocused(value => !value);
        return;
      }
      if (matchesShortcutCombo(e, sc.brush_size_inc)) {
        e.preventDefault();
        if (s.activeTool === 'eraser') s.setEraserSize(s.eraserSize + (s.eraserSize >= 20 ? 4 : 2));
        else if (s.activeTool === 'liquify') s.setLiquifySize(s.liquifySize + 10);
        else s.setBrushSize(s.brushSize + (s.brushSize >= 20 ? 4 : 2));
        return;
      }
      if (matchesShortcutCombo(e, sc.brush_size_dec)) {
        e.preventDefault();
        if (s.activeTool === 'eraser') s.setEraserSize(s.eraserSize - (s.eraserSize > 20 ? 4 : 2));
        else if (s.activeTool === 'liquify') s.setLiquifySize(s.liquifySize - 10);
        else s.setBrushSize(s.brushSize - (s.brushSize > 20 ? 4 : 2));
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_play)) {
        if (!e.repeat) {
          e.preventDefault();
          s.togglePlay();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_onion)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleOnionSkin();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_light_table)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleLightTable();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_ref)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleReferenceWindow();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_notes)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleNotesPanel();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.flip_x)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleFlipX();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.reset_view)) {
        e.preventDefault();
        s.resetView();
        return;
      }
      if (matchesShortcutCombo(e, sc.swap_colors)) {
        if (!e.repeat) s.swapColors();
        return;
      }
      if (matchesShortcutCombo(e, sc.crop_mode)) {
        if (!e.repeat) s.setCropMode(!s.cropMode);
        return;
      }
      if (matchesShortcutCombo(e, sc.tool_brush)) { switchBrush(false); return; }
      if (matchesShortcutCombo(e, sc.tool_smudge)) { switchBrush(true); return; }
      if (matchesShortcutCombo(e, sc.tool_eraser)) { s.setTool('eraser'); return; }
      if (matchesShortcutCombo(e, sc.tool_pencil)) { s.setTool('pencil'); return; }
      if (matchesShortcutCombo(e, sc.tool_paint)) { s.setTool('paint'); return; }
      if (matchesShortcutCombo(e, sc.tool_enclosefill)) { s.setTool('enclosefill'); return; }
      if (matchesShortcutCombo(e, sc.tool_gradient)) { s.setTool('gradient'); return; }
      if (matchesShortcutCombo(e, sc.tool_lasso)) { s.setTool('lasso'); return; }
      if (matchesShortcutCombo(e,sc.magic_stroke)) { if(!e.repeat) window.dispatchEvent(new Event('celsketch:magic-stroke')); return; }
      if (matchesShortcutCombo(e,sc.symmetry_guide)) { if(!e.repeat) s.toggleSymmetry(); return; }
      if (matchesShortcutCombo(e,sc.perspective_guide)) { if(!e.repeat) s.setPerspectiveMode(((s.perspectiveMode+1)%5) as typeof s.perspectiveMode); return; }
      if (matchesShortcutCombo(e, sc.tool_magicwand)) { s.setTool('magicwand'); return; }
      if (matchesShortcutCombo(e, sc.tool_liquify)) { s.setTool('liquify'); return; }
      if (matchesShortcutCombo(e, sc.tool_line)) { s.setTool('line'); return; }
      if (matchesShortcutCombo(e, sc.tool_rectangle)) { s.activateShapeGroup(false); return; }
      if (matchesShortcutCombo(e, sc.tool_ellipse)) { s.setTool('ellipse'); return; }
      if (matchesShortcutCombo(e, sc.tool_text)) { s.setTool('text'); return; }
      if (matchesShortcutCombo(e, sc.tool_eyedropper)) { s.setTool('eyedropper'); return; }
      if (matchesShortcutCombo(e, sc.tool_hand)) { s.setTool('hand'); return; }
      if (matchesShortcutCombo(e, sc.tool_zoom)) { s.setTool('zoom'); return; }

      const lower = e.key.toLowerCase();
      // Special Alt+G shortcut for Polygonal Lasso Fill; ignore other Alt+key combos so menu/Alt-picker never triggers tools!
      if (e.altKey) {
        if (lower === 'g') {
          e.preventDefault();
          s.setTool('polylassofill');
        }
        return;
      }

      switch (lower) {
        case 'q': if (e.shiftKey) s.setTool('polylasso'); break;
        case 'm': s.activateSelectionGroup(e.shiftKey); break;
        case 'g': if (e.shiftKey) s.setTool('lassofill'); break;
        case 'u': if (e.shiftKey) s.activateShapeGroup(true); break;
        case ',':
        case '<':
        case '.':
        case '>': {
          if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey) return;
          if (!warmup && workspace !== 'animation') return;
          e.preventDefault();
          const forward = lower === '.' || lower === '>';
          if (warmup) s.setCurrentFrame(s.currentFrame + (forward ? 1 : -1));
          else if (forward) s.nextFrame();
          else s.prevFrame();
          return;
        }
        case 'f5':
          e.preventDefault();
          if (e.shiftKey) s.reduceExposureShiftF5();
          else s.extendExposureF5();
          break;
        case 'f6':
          e.preventDefault();
          s.duplicateFrameToNext();
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [workspace, focused, warmup]);

  const recoveryBanner = recoveryOffer ? (
    <div
      style={{
        position: 'fixed',
        bottom: 28,
        right: 18,
        zIndex: 9999,
        background: '#1e293b',
        border: '1px solid #3b82f6',
        borderRadius: 8,
        padding: '10px 14px',
        boxShadow: '0 10px 28px rgba(0,0,0,0.7)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        maxWidth: 340
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 700, color: '#e0f2fe' }}>
        Backup de Auto-Save encontrado!
      </div>
      <div style={{ fontSize: 11, color: '#94a3b8' }}>
        {recoveryOffer.legacy ? "Cena recuperada" : recoveryOffer.name} · {new Date(recoveryOffer.mtimeMs).toLocaleString('pt-BR')}. Deseja restaurar?
      </div>
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <button
          className="icon-btn"
          disabled={recovering}
          onClick={async () => {
            setRecovering(true);
            try {
              const result = await window.harmonyAPI?.clearRecovery(recoveryOffer.recoveryId);
              if (result?.ok) setRecoveries(entries => entries.slice(1));
              else alert('Não foi possível descartar o backup.');
            } finally {
              setRecovering(false);
            }
          }}
          style={{ padding: '4px 10px', fontSize: 11 }}
        >
          Descartar
        </button>
        <button
          className="icon-btn active"
          disabled={recovering}
          onClick={async () => {
            setRecovering(true);
            try {
              const payload = await window.harmonyAPI?.checkRecovery(recoveryOffer.recoveryId);
              if (!payload?.exists) throw new Error('Backup indisponível');
              const parsed = await openProject(payload);
              const loaded = useHarmonyStore.getState().loadProjectData(parsed, null);
              registerRecovery(loaded.sceneId, recoveryOffer.recoveryId);
              setRecoveries(entries => entries.slice(1));
              useHarmonyStore.setState({ isDirty: true });
              if (parsed.audioTrackPath && window.harmonyAPI?.readAudioByPath) {
                const audioRes = await window.harmonyAPI.readAudioByPath(parsed.audioTrackPath);
                if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
                  const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
                  if (track) {
                    useHarmonyStore.getState().attachLoadedAudio(loaded.sceneId, track);
                  }
                }
              }

            } catch (err) {
              console.error('Failed to parse recovery:', err);
              alert('Não foi possível concluir a recuperação.');
            } finally {
              setRecovering(false);
            }
          }}
          style={{ padding: '4px 12px', fontSize: 11, fontWeight: 600 }}
        >
          Restaurar Cena
        </button>
      </div>
    </div>
  ) : null;

  const [returningToLibrary, setReturningToLibrary] = useState(false);
  if (showWelcome && returningToLibrary) return null;
  if (showWelcome && startingFromLibrary) return (
    <div role="status" style={{display:'grid',placeItems:'center',height:'100vh',background:'var(--bg-app)',color:'var(--text-muted)',fontSize:13}}>
      Abrindo o CelSketch…
    </div>
  );
  if (showWelcome) {
    return (
      <Suspense fallback={<div style={{ width: '100vw', height: '100vh', background: '#171920' }} />}>
        <WelcomeScreen />
        <NewProjectModal />
        {recoveryBanner}
        {closeConfirmOpen && (
          <UnsavedCloseModal open={closeConfirmOpen} onClose={() => setCloseConfirmOpen(false)} />
        )}
      </Suspense>
    );
  }

  return (
    <div className="app-shell" data-workspace={workspace} data-drawing-focus={focused}>
      {shortcutEditor}
      {graphOpen&&<NodeView close={()=>setGraphOpen(false)}/>}
      <EditorUpdateOffer />
      <TitleBar actionsHost={focused ? null : actionsHost} commandsBlocked={closeConfirmOpen || !!wheelOrigin} onToggleFocus={()=>setFocused(value=>!value)}
        onOpenWheel={() => setWheelOrigin({x:window.innerWidth/2,y:window.innerHeight/2})} />
      {wheelOrigin && <ToolWheel origin={wheelOrigin} onClose={()=>setWheelOrigin(null)} />}

      <PanelWorkspace workspace={workspace} focused={focused} contents={{
        navigator:<Suspense fallback={null}><NavigatorPanel /></Suspense>,
        post:<Suspense fallback={null}><PostProcessModal /></Suspense>,
        tools:<ToolsBar />, color:<ColorPanel />, recent:<RecentColors />, properties:<PropertiesPanel />, brushes:<BrushesPanel />,
        layers:<IllustrationShelf />, timeline:<TimelinePanel hidden={focused} />
      }} notes={notesPanelOpen && (
          <DockablePanel
            key={workspace + "Tarefas & Notas"}
            workspace={workspace}
            title="Tarefas & Notas"
            dockSide="right"
            defaultDockedSize={295}
            minDockedSize={220}
            maxDockedSize={520}
            defaultFloatPos={{ x: 650, y: 90 }}
            defaultFloatSize={{ w: 320, h: 480 }}
            onClose={toggleNotesPanel}
          >
            <Suspense fallback={null}>
              <NotesChecklistPanel />
            </Suspense>
          </DockablePanel>
      )}>
        <div className="center-pane">
          <div className="panel-tabs scene-header">
            <div className="scene-strip" ref={sceneStrip} role="group" aria-label="Cenas abertas">
              {openScenes.map((scene) => {
                const isActive = scene.id === activeSceneId;
                const tabDirty = isActive ? isDirty : scene.isDirty;
                return (
                  <div
                    key={scene.id}
                    onClick={() => switchSceneTab(scene.id)}
                    className={`panel-tab ${isActive ? 'active' : ''}`}
                  >
                    <button
                      className="scene-name"
                      aria-pressed={isActive}
                      title={scene.name + '.celsketch'}
                    >
                      <span>{scene.name}</span>
                      {tabDirty && <b aria-label="Alterações não salvas">*</b>}
                    </button>
                    <button
                      className="scene-close"
                      aria-label={'Fechar cena ' + scene.name}
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (tabDirty) {
                          const ok = window.confirm(
                            `A cena "${scene.name}" tem alterações não salvas. Deseja fechar mesmo assim?`
                          );
                          if (!ok) return;
                        }
                        const api = window.harmonyAPI;
                        const last = openScenes.length === 1 && api?.openLauncher && api.confirmClose;
                        if (last) setReturningToLibrary(true);
                        await (await import('./components/canvas/useTimelapseCapture')).flushRecording();
                        closeSceneTab(scene.id);
                        void discardSceneRecovery(scene.id).catch(console.warn).then(async () => {
                          if (!last || useHarmonyStore.getState().openScenes.length) return;
                          const result = await api.openLauncher!();
                          if (result.ok && !useHarmonyStore.getState().openScenes.length) {
                            await api.confirmClose!(false);
                          }
                        }).catch(console.warn).finally(() => setReturningToLibrary(false));
                      }}
                      title="Fechar cena"
                    >
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
              <button
                onClick={() => useHarmonyStore.getState().setNewProjectModalOpen(true)}
                title="Nova cena em nova aba (Ctrl+N)"
                className="scene-add"
              >
                <Plus size={13} />
              </button>
            </div>
            <div className="scene-actions" ref={setActionsHost}/>
            {!focused && <QuickBrush />}
            <button className="icon-btn focus-enter" onClick={() => setFocused(true)} title="Modo de desenho focado (F8)">
              <Maximize2 size={14} />
            </button>
          </div>

          {focused && <FocusBrushControls onExit={() => setFocused(false)} />}
          {warmup && <WarmupGuide />}
          <CanvasStage onOpenWheel={origin=>{
            const state = useHarmonyStore.getState();
            if (!state.showWelcome && !hasAnyBlockingModal(state) && !closeConfirmOpen) setWheelOrigin(origin);
          }} />
        </div>

      </PanelWorkspace>
      <Suspense fallback={null}>
        <LazyModalHost closeConfirmOpen={closeConfirmOpen} onCloseConfirm={() => setCloseConfirmOpen(false)} />
      </Suspense>
      {recoveryBanner}

      <div className="status-bar drawing-status">
        <span className="drawing-context">
          <strong>{activeTool}</strong>
          <span title={activeLayerName}>{activeLayerName || 'Sem camada'}</span>
        </span>
        <span className="drawing-timing">
          {lastAutoSaveTime && <span>Autossalvo às {lastAutoSaveTime}</span>}
          <StatusBarFrame />
        </span>
      </div>
    </div>
  );
};

export default App;
