import type { LibraryAction } from '../electron/libraryAction';
import { useStudio } from './store/illustration';
import { IllustrationShelf } from './components/IllustrationShelf';
import { FocusBrushControls } from './components/FocusBrushControls';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Maximize2, Plus, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { TitleBar, saveProjectThumbnail } from './components/TitleBar';
import { ToolsBar } from './components/ToolsBar';
import { CanvasStage } from './components/CanvasStage';
import { RightPanel } from './components/RightPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { DockablePanel } from './components/DockablePanel';
import { useHarmonyStore } from './store/useHarmonyStore';
import { hasAnyBlockingModal } from './store/storeHelpers';
import { matchesShortcutCombo } from './utils/shortcuts';
import { isTextEditingTarget, decodeAudioBufferTrack } from './utils/appUtils';
import { packProjectToZip, unpackProjectPayload } from './utils/projectCodec';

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
    postProcessModalOpen,
    settingsModalOpen,
    newProjectModalOpen,
    exportModalOpen,
    referenceWindowOpen
  } = useHarmonyStore(
    useShallow((s) => ({
      hsvModalOpen: s.hsvModalOpen,
      levelsModalOpen: s.levelsModalOpen,
      blurModalOpen: s.blurModalOpen,
      postProcessModalOpen: s.postProcessModalOpen,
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
      {postProcessModalOpen && <PostProcessModal />}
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
      CelSketch (Windows x64) &nbsp;|&nbsp; {fps} FPS &nbsp;|&nbsp; Frame {currentFrame}
    </>
  );
};

const ToolWheel = React.lazy(() => import('./components/ToolWheel').then(m => ({ default: m.ToolWheel })));

export const App: React.FC = () => {
  const [startingFromLibrary, setStartingFromLibrary] = useState(() => new URLSearchParams(location.search).has('libraryAction'));
  const workspace = useStudio(s => s.workspace);
  const pointer = React.useRef<{ x: number; y: number } | null>(null);
  const [wheelOrigin,setWheelOrigin] = useState<{ x: number; y: number } | null>(null);
  const openWheel = () => setWheelOrigin(pointer.current ?? { x: window.innerWidth/2, y: window.innerHeight/2 });
  const [focused, setFocused] = useState(false);
  const [recoveryOffer, setRecoveryOffer] = useState<{ content?: string; bytes?: Uint8Array; mtimeMs: number } | null>(null);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const closeConfirmOpenRef = React.useRef(false);
  closeConfirmOpenRef.current = closeConfirmOpen;
  const savingRef = React.useRef(false);
  const lastAutoSavedRef = React.useRef<{
    sceneId: string;
    layers: unknown;
    swatches: unknown;
    postProcess: unknown;
    referenceBoard: unknown;
    study: unknown;
    sceneNotes: unknown;
    fps: number;
    totalFrames: number;
    playStart: number;
    playEnd: number;
    timelineMarkers: unknown;
    audioTrack: unknown;
  } | null>(null);

  useEffect(() => {
    const unsub = window.harmonyAPI?.onRequestClose?.(() => {
      setCloseConfirmOpen(true);
    });
    const unsubRefColor = window.harmonyAPI?.onRefColorPicked?.((hex) => {
      if (!hex) return;
      const st = useHarmonyStore.getState();
      st.setActiveColor(hex);
      st.pushRecentColor(hex);
    });
    const unsubRefBoard = window.harmonyAPI?.onRefBoardUpdated?.((json) => {
      if (!json) return;
      try {
        const parsed = JSON.parse(json);
        if (!parsed || typeof parsed !== 'object') return;
        useHarmonyStore.getState().setReferenceBoard(
          {
            items: Array.isArray(parsed.items) ? parsed.items : [],
            groups: Array.isArray(parsed.groups) ? parsed.groups : [],
            grayscale: Boolean(parsed.grayscale)
          },
          true
        );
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
    activeLayerId,
    layers,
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
      activeLayerId: s.activeLayerId,
      layers: s.layers,
      lastAutoSaveTime: s.lastAutoSaveTime,
      autoSaveEnabled: s.autoSaveEnabled,
      autoSaveIntervalSec: s.autoSaveIntervalSec,
      setLastAutoSaveTime: s.setLastAutoSaveTime,
      notesPanelOpen: s.notesPanelOpen,
      toggleNotesPanel: s.toggleNotesPanel
    }))
  );

  // Sync active scene's Reference Board to any popped-out multi-monitor Reference Window when switching scenes or loading files
  useEffect(() => {
    if (showWelcome) return;
    const board = useHarmonyStore.getState().referenceBoard;
    window.harmonyAPI?.refSetBoardState?.(
      JSON.stringify({
        items: board?.items || [],
        groups: board?.groups || [],
        grayscale: Boolean(board?.grayscale)
      })
    ).catch(() => {});
  }, [activeSceneId, showWelcome]);

  // Open project helper (handles Explorer double-click + saved audio reload)
  const openProjectPathDirectly = async (filePath: string) => {
    if (!window.harmonyAPI) return;
    try {
      const res = await window.harmonyAPI.openProjectByPath(filePath);
      if (res.error) throw new Error(res.error);
      if (res.canceled || (!res.content && !res.bytes) || !res.filePath) return;
      const parsed = await unpackProjectPayload(res);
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
    if (!api) return;

    const performAction = (action: LibraryAction|null) => {
      const state = useHarmonyStore.getState();
      if (action && typeof action === 'object') state.createNewScene(action.name, action.width, action.height, action.fps, action.frames);
      if (action === 'new') state.setNewProjectModalOpen(true);
      if (action === 'warmup') state.createWarmupScene();
    };
    const unsubAction = api.onLibraryAction?.(performAction);
    api.takeLibraryAction?.().then(performAction).finally(() => setStartingFromLibrary(false));
    api.getLaunchFile?.().then((launchFile) => {
      if (launchFile) {
        openProjectPathDirectly(launchFile);
      }
    });

    const unsubOpen = api.onOpenExternalFile?.((fp) => {
      if (fp) openProjectPathDirectly(fp);
    });

    api.checkRecovery?.().then((rec) => {
      if (active && rec?.exists && (rec.content || rec.bytes)) {
        setRecoveryOffer({ content: rec.content, bytes: rec.bytes, mtimeMs: rec.mtimeMs || Date.now() });
      }
    });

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
      const last = lastAutoSavedRef.current;
      if (
        last &&
        last.sceneId === state.activeSceneId &&
        last.layers === state.layers &&
        last.swatches === state.swatches &&
        last.postProcess === state.postProcess &&
        last.referenceBoard === state.referenceBoard &&
        last.study === state.study &&
        last.sceneNotes === state.sceneNotes &&
        last.fps === state.fps &&
        last.totalFrames === state.totalFrames &&
        last.playStart === state.playStart &&
        last.playEnd === state.playEnd &&
        last.timelineMarkers === state.timelineMarkers &&
        last.audioTrack === state.audioTrack
      ) {
        return;
      }

      const execute = async () => {
        if (busy) return;
        const fresh = useHarmonyStore.getState();
        if (fresh.showWelcome || !fresh.isDirty || fresh.isPlaying || (window as any).__celsketchDrawing) return;
        busy = true;
        try {
          const targetSceneId = fresh.activeSceneId;
          const targetName = fresh.projectName;
          const targetPath = fresh.projectPath;
          const snap = {
            sceneId: targetSceneId,
            layers: fresh.layers,
            swatches: fresh.swatches,
            postProcess: fresh.postProcess,
            referenceBoard: fresh.referenceBoard,
            study: fresh.study,
            sceneNotes: fresh.sceneNotes,
            fps: fresh.fps,
            totalFrames: fresh.totalFrames,
            playStart: fresh.playStart,
            playEnd: fresh.playEnd,
            timelineMarkers: fresh.timelineMarkers,
            audioTrack: fresh.audioTrack
          };
          const packed = await packProjectToZip(fresh.exportProjectData());
          const res = await window.harmonyAPI!.autoSave(packed, targetPath);
          if (res?.ok) {
            lastAutoSavedRef.current = snap;
            // If Auto-Save saved directly to the real project file, clear dirty ONLY on targetSceneId if nothing changed mid-save!
            if (res.savedToProject && targetPath) {
              const latest = useHarmonyStore.getState();
              const unchanged =
                latest.activeSceneId === targetSceneId &&
                latest.projectPath === targetPath &&
                latest.layers === snap.layers &&
                latest.swatches === snap.swatches &&
                latest.postProcess === snap.postProcess &&
                latest.referenceBoard === snap.referenceBoard &&
                latest.study === snap.study &&
                latest.sceneNotes === snap.sceneNotes &&
                latest.fps === snap.fps &&
                latest.totalFrames === snap.totalFrames &&
                latest.playStart === snap.playStart &&
                latest.playEnd === snap.playEnd &&
                latest.timelineMarkers === snap.timelineMarkers &&
                latest.audioTrack === snap.audioTrack;
              latest.markSceneSaved(targetSceneId, targetName, targetPath, unchanged);
              if (latest.activeSceneId === targetSceneId) {
                saveProjectThumbnail(targetPath);
              }
            }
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
      const s = useHarmonyStore.getState();
      if (s.showWelcome || hasAnyBlockingModal(s) || closeConfirmOpenRef.current) {
        return;
      }
      if (isTextEditingTarget(e.target)) return;
      if (matchesShortcutCombo(e,s.customShortcuts.tool_wheel)) {
        e.preventDefault();
        if (!e.repeat) openWheel();
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        let handledCtrl = true;
        if (k === 'z') {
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
              const parsed = await unpackProjectPayload(res);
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
          s.copyCurrentFrame();
        } else if (k === 'v') {
          // Let ReferenceWindow receive native clipboard image paste when focused/hovered!
          const targetEl = e.target instanceof HTMLElement ? e.target : null;
          const insideRef = Boolean(targetEl?.closest('[data-ref-window]'));
          const refHovered = Boolean(document.querySelector('[data-ref-window="active"]'));
          if (insideRef || refHovered) return;
          e.preventDefault();
          s.pasteToCurrentFrame();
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
            const targetSceneId = s.activeSceneId;
            const snapLayers = s.layers;
            const snapSwatches = s.swatches;
            const snapPost = s.postProcess;
            const snapRef = s.referenceBoard;
            const snapStudy = s.study;
            const snapNotes = s.sceneNotes;
            const snapFps = s.fps;
            const snapTotal = s.totalFrames;
            const snapStart = s.playStart;
            const snapEnd = s.playEnd;
            const snapMarkers = s.timelineMarkers;
            const snapAudio = s.audioTrack;
            const data = await packProjectToZip(s.exportProjectData());
            const res = e.shiftKey
              ? await window.harmonyAPI.saveProjectAs(data, s.projectName)
              : await window.harmonyAPI.saveProject(data, s.projectPath, s.projectName);
            if (res.error) {
              window.alert(`Erro ao salvar projeto: ${res.error}`);
            } else if (!res.canceled && res.filePath) {
              const name = res.filePath.split(/[\\/]/).pop()?.replace(/\.(celsketch|nexo|hrm)$/i, '') || s.projectName;
              const latest = useHarmonyStore.getState();
              const unchanged =
                latest.activeSceneId === targetSceneId &&
                latest.layers === snapLayers &&
                latest.swatches === snapSwatches &&
                latest.postProcess === snapPost &&
                latest.referenceBoard === snapRef &&
                latest.study === snapStudy &&
                latest.sceneNotes === snapNotes &&
                latest.fps === snapFps &&
                latest.totalFrames === snapTotal &&
                latest.playStart === snapStart &&
                latest.playEnd === snapEnd &&
                latest.timelineMarkers === snapMarkers &&
                latest.audioTrack === snapAudio;
              latest.markSceneSaved(targetSceneId, name, res.filePath, unchanged);
              if (latest.activeSceneId === targetSceneId) {
                saveProjectThumbnail(res.filePath);
              }
              try {
                const raw = localStorage.getItem('celsketch_recent_projects');
                const list: string[] = raw ? JSON.parse(raw) : [];
                const updated = [res.filePath, ...list.filter((p) => p !== res.filePath)].slice(0, 12);
                localStorage.setItem('celsketch_recent_projects', JSON.stringify(updated));
              } catch {
                // ignore storage errors
              }
            }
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

      if (e.key === 'ArrowRight') {
        if (e.target instanceof HTMLInputElement && e.target.type === 'range') return;
        e.preventDefault();
        if (e.altKey) s.jumpToNextDrawing();
        else s.nextFrame();
        return;
      }
      if (e.key === 'ArrowLeft') {
        if (e.target instanceof HTMLInputElement && e.target.type === 'range') return;
        e.preventDefault();
        if (e.altKey) s.jumpToPrevDrawing();
        else s.prevFrame();
        return;
      }

      // Customizable shortcuts (Settings -> Atalhos)
      const sc = s.customShortcuts;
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
      if (matchesShortcutCombo(e, sc.tool_brush)) { s.setTool('brush'); return; }
      if (matchesShortcutCombo(e, sc.tool_eraser)) { s.setTool('eraser'); return; }
      if (matchesShortcutCombo(e, sc.tool_pencil)) { s.setTool('pencil'); return; }
      if (matchesShortcutCombo(e, sc.tool_paint)) { s.setTool('paint'); return; }
      if (matchesShortcutCombo(e, sc.tool_enclosefill)) { s.setTool('enclosefill'); return; }
      if (matchesShortcutCombo(e, sc.tool_gradient)) { s.setTool('gradient'); return; }
      if (matchesShortcutCombo(e, sc.tool_lasso)) { s.setTool('lasso'); return; }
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
        case '.':
          s.nextFrame();
          break;
        case ',':
          s.prevFrame();
          break;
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
  }, []);

  const activeLayerIdx = layers.findIndex((l) => l.id === activeLayerId);
  const activeLayer = activeLayerIdx >= 0 ? layers[activeLayerIdx] : undefined;
  let activeClipBaseName: string | null = null;
  if (activeLayer?.type === 'drawing' && activeLayer.clippingMask) {
    for (let k = activeLayerIdx + 1; k < layers.length; k++) {
      if (layers[k].type !== 'drawing') continue;
      if (!layers[k].clippingMask) {
        activeClipBaseName = layers[k].name;
        break;
      }
    }
  }

  const [clipToast, setClipToast] = useState<{ text: string; active: boolean; warn?: boolean } | null>(null);
  const prevClipRef = React.useRef<{ id: string | undefined; clipped: boolean }>({
    id: activeLayer?.id,
    clipped: Boolean(activeLayer?.clippingMask)
  });

  useEffect(() => {
    const currId = activeLayer?.id;
    const currClipped = Boolean(activeLayer?.type === 'drawing' && activeLayer.clippingMask);
    const prev = prevClipRef.current;
    prevClipRef.current = { id: currId, clipped: currClipped };
    if (!currId || prev.id !== currId || prev.clipped === currClipped) return;

    if (currClipped) {
      setClipToast({
        text: activeClipBaseName
          ? `⤵ Clipping Mask ATIVO → recortado em "${activeClipBaseName}"`
          : '⤵ Clipping Mask ATIVO (adicione uma camada de desenho abaixo como base)',
        active: true,
        warn: !activeClipBaseName
      });
    } else {
      setClipToast({
        text: `Clipping Mask DESATIVADO em "${activeLayer?.name || 'Camada'}"`,
        active: false
      });
    }
    const timer = window.setTimeout(() => setClipToast(null), 1900);
    return () => window.clearTimeout(timer);
  }, [activeLayer?.id, activeLayer?.type, activeLayer?.clippingMask, activeLayer?.name, activeClipBaseName]);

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
        Encontramos uma cena salva automaticamente em {new Date(recoveryOffer.mtimeMs).toLocaleString('pt-BR')}. Deseja restaurar?
      </div>
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <button
          className="icon-btn"
          onClick={() => {
            window.harmonyAPI?.clearRecovery?.();
            setRecoveryOffer(null);
          }}
          style={{ padding: '4px 10px', fontSize: 11 }}
        >
          Descartar
        </button>
        <button
          className="icon-btn active"
          onClick={async () => {
            try {
              const parsed = await unpackProjectPayload(recoveryOffer);
              const loaded = useHarmonyStore.getState().loadProjectData(parsed, null);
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
              window.harmonyAPI?.clearRecovery?.();
              setRecoveryOffer(null);
            } catch (err) {
              console.error('Failed to parse recovery:', err);
              alert('Não foi possível restaurar o backup de recuperação (arquivo corrompido).');
            }
          }}
          style={{ padding: '4px 12px', fontSize: 11, fontWeight: 600 }}
        >
          Restaurar Cena
        </button>
      </div>
    </div>
  ) : null;

  if (showWelcome && startingFromLibrary) return null;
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
      <TitleBar onOpenWheel={() => setWheelOrigin({x:window.innerWidth/2,y:window.innerHeight/2})} />
      {wheelOrigin && <Suspense fallback={null}><ToolWheel origin={wheelOrigin} onClose={()=>setWheelOrigin(null)} /></Suspense>}

      <div className="workspace-main">
        <DockablePanel
          key={workspace + "Tools"}
          workspace={workspace}
          title="Tools"
          dockSide="left"
          defaultDockedSize={46}
          minDockedSize={42}
          maxDockedSize={140}
          defaultFloatPos={{ x: 24, y: 90 }}
          defaultFloatSize={{ w: 92, h: 360 }}
        >
          <ToolsBar />
        </DockablePanel>

        <div className="center-pane" onPointerMove={e => { if (!e.buttons) pointer.current = { x:e.clientX,y:e.clientY }; }}>
          <div className="panel-tabs" style={{ overflowX: 'auto' }}>
            {openScenes.map((scene) => {
              const isActive = scene.id === activeSceneId;
              const tabDirty = isActive ? isDirty : scene.isDirty;
              return (
                <div
                  key={scene.id}
                  onClick={() => switchSceneTab(scene.id)}
                  className={`panel-tab ${isActive ? 'active' : ''}`}
                  style={{ gap: 8, paddingRight: 6 }}
                >
                  <span>
                    {scene.name}.celsketch{tabDirty ? ' *' : ''}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (tabDirty) {
                        const ok = window.confirm(
                          `A cena "${scene.name}" tem alterações não salvas. Deseja fechar mesmo assim?`
                        );
                        if (!ok) return;
                      }
                      closeSceneTab(scene.id);
                    }}
                    title="Fechar cena"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: isActive ? '#ddd' : '#888',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      padding: 1
                    }}
                  >
                    <X size={11} />
                  </button>
                </div>
              );
            })}
            <button
              onClick={() => useHarmonyStore.getState().setNewProjectModalOpen(true)}
              title="Nova cena em nova aba (Ctrl+N)"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#aaa',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                padding: '0 8px',
                height: 23,
                flexShrink: 0
              }}
            >
              <Plus size={13} />
            </button>
            <button className="icon-btn focus-enter" onClick={() => setFocused(true)} title="Modo de desenho focado (F8)">
              <Maximize2 size={14} />
            </button>
          </div>

          {focused && <FocusBrushControls onExit={() => setFocused(false)} />}
          <CanvasStage />
        </div>

        <DockablePanel
          key={workspace + "Colour & Brushes"}
          workspace={workspace}
          title="Colour & Brushes"
          dockSide="right"
          defaultDockedSize={285}
          minDockedSize={210}
          maxDockedSize={560}
          defaultFloatPos={{ x: 960, y: 90 }}
          defaultFloatSize={{ w: 290, h: 460 }}
        >
          <RightPanel />
          {workspace === "illustration" && <IllustrationShelf />}
        </DockablePanel>

        {notesPanelOpen && (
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
        )}
      </div>

      {workspace === "animation" && <DockablePanel
        key={workspace + "Timeline"}
        workspace={workspace}
        title="Timeline"
        dockSide="bottom"
        defaultDockedSize={225}
        minDockedSize={120}
        maxDockedSize={480}
        defaultFloatPos={{ x: 140, y: 520 }}
        defaultFloatSize={{ w: 860, h: 240 }}
      >
        <TimelinePanel hidden={focused} />
      </DockablePanel>}
      <Suspense fallback={null}>
        <LazyModalHost closeConfirmOpen={closeConfirmOpen} onCloseConfirm={() => setCloseConfirmOpen(false)} />
      </Suspense>
      {clipToast && (
        <div
          data-clipping-toast="true"
          style={{
            position: 'fixed',
            top: 96,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1800,
            pointerEvents: 'none',
            padding: '7px 14px',
            borderRadius: 99,
            background: clipToast.active
              ? clipToast.warn
                ? 'rgba(120, 53, 15, 0.94)'
                : 'rgba(136, 19, 55, 0.94)'
              : 'rgba(30, 41, 59, 0.94)',
            border: `1px solid ${
              clipToast.active ? (clipToast.warn ? '#f59e0b' : '#fb7185') : '#64748b'
            }`,
            color: '#fff',
            fontSize: 12,
            fontWeight: 700,
            boxShadow: '0 8px 26px rgba(0,0,0,0.55)',
            whiteSpace: 'nowrap'
          }}
        >
          {clipToast.text}
        </div>
      )}
      {recoveryBanner}

      <div className="status-bar">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span>
            Tool: <strong>{activeTool.toUpperCase()}</strong> &nbsp;|&nbsp; Layer:{' '}
            <strong>{activeLayer?.name || 'None'}</strong>
          </span>
          {activeLayer?.type === 'drawing' && activeLayer.clippingMask && (
            <span
              data-status-clipping="true"
              style={{
                fontSize: 10,
                fontWeight: 800,
                padding: '0 6px',
                borderRadius: 99,
                background: activeClipBaseName ? 'rgba(244, 63, 94, 0.28)' : 'rgba(245, 158, 11, 0.28)',
                border: `1px solid ${activeClipBaseName ? '#f43f5e' : '#f59e0b'}`,
                color: activeClipBaseName ? '#ffe4e6' : '#fde68a',
                lineHeight: '15px'
              }}
            >
              {activeClipBaseName ? `⤵ CLIP → ${activeClipBaseName}` : '⚠ CLIP (sem base)'}
            </span>
          )}
        </span>
        <span>
          {lastAutoSaveTime && (
            <span style={{ color: '#4ade80', marginRight: 10 }}>AutoSaved {lastAutoSaveTime}</span>
          )}
          <StatusBarFrame />
        </span>
      </div>
    </div>
  );
};

export default App;
