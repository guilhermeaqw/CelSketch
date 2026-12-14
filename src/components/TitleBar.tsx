import './TopToolbar.css';
import { toggleTheme } from '../theme';
import { TitleMenu } from './TitleMenu';
import { PenTool as WorkspacePen } from 'lucide-react';
import React, { useState, useRef, useEffect } from 'react';
import {
  Minus,
  Square,
  X,
  Undo2,
  Redo2,
  Grid3X3,
  Download,
  Camera,
  Sparkles,
  ChevronDown,
  Settings,
  CheckSquare
} from 'lucide-react';
import { TitleBarPopovers } from './TitleBarPopovers';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { hasActivePostProcess } from '../utils/postProcessUtils';
import { parseExternalArtwork } from '../utils/importer';
import { pickSupportedVideoCodec } from '../utils/exporter';
import { decodeAudioBufferTrack } from '../utils/appUtils';
import { unpackProjectPayload } from '../utils/projectCodec';
import { countPendingTasks } from '../utils/notesUtils';
import { loadRecentPaths, saveProject, saveRecentPath } from '../utils/projectSave';
import { useStudio, preference, remember } from '../store/illustration';

import { formatShortcutLabel } from '../utils/shortcuts';

export const TitleBar: React.FC<{ onOpenWheel: () => void }> = ({ onOpenWheel }) => {
  const [supportExpanded, setSupportExpanded] = useState(true);
  const wheelKey = useHarmonyStore(s => s.customShortcuts.tool_wheel);
  const hasStudy = useHarmonyStore(s => Boolean(s.study));
  const [illustrationToolbar,setIllustrationToolbar] = useState(() => preference('illustrationToolbar', false));
  const workspace = useStudio(s => s.workspace);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openPopover, setOpenPopover] = useState<{ kind: 'guides' | 'rec' | 'stroke'; left: number; top: number } | null>(null);
  const [recentProjects, setRecentProjects] = useState<string[]>(() => loadRecentPaths());
  const [timelapseBusy, setTimelapseBusy] = useState(false);
  const [appVersion, setAppVersion] = useState<string>('');
  const [availableUpdateVer, setAvailableUpdateVer] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const guidesBtnRef = useRef<HTMLButtonElement>(null);
  const strokeBtnRef = useRef<HTMLButtonElement>(null);
  const recBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    const api = window.harmonyAPI;
    api?.getAppInfo?.().then((info) => {
      if (active && info?.version) setAppVersion(info.version);
    });
    api?.getLastUpdateCheck?.().then((res) => {
      if (active && res?.updateAvailable) setAvailableUpdateVer(res.latestVersion);
    });
    const unsub = api?.onUpdateStatusChanged?.((res) => {
      if (!active) return;
      setAvailableUpdateVer(res?.updateAvailable ? res.latestVersion : null);
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  const savingRef = useRef(false);

  // Refresh Recent Projects whenever File menu opens so Ctrl+S / Ctrl+O / Explorer opens show up immediately
  useEffect(() => {
    if (openMenu === 'file') {
      setRecentProjects(loadRecentPaths());
    }
  }, [openMenu]);

  const {
    projectName,
    projectPath,
    canvasWidth,
    canvasHeight,
    showGrid,
    perspectiveMode,
    symmetryMode,
    showCameraFrame,
    cameraViewMode,
    hasCameraLayer,
    postProcessModalOpen,
    postProcessActive,
    lightTable,
    onionSkin,
    grayscaleMode,
    rotation,
    autoSaveEnabled,
    autoSaveIntervalSec,
    timelapseRecording,
    timelapseRootDir,
    timelapseCount,
    performanceMode,
    referenceWindowOpen,
    notesPanelOpen,
    pendingSceneTasks,
    showBrushSizeHud,
    canUndo,
    canRedo
  } = useHarmonyStore(
    useShallow((s) => ({
      projectName: s.projectName,
      projectPath: s.projectPath,
      canvasWidth: s.canvasWidth,
      canvasHeight: s.canvasHeight,
      showGrid: s.showGrid,
      perspectiveMode: s.perspectiveMode,
      symmetryMode: s.symmetryMode,
      showCameraFrame: s.showCameraFrame,
      cameraViewMode: s.cameraViewMode,
      hasCameraLayer: s.layers.some((l) => l.type === 'camera' && l.visible),
      postProcessModalOpen: s.postProcessModalOpen,
      postProcessActive: hasActivePostProcess(s.postProcess),
      lightTable: s.lightTable,
      onionSkin: s.onionSkin,
      grayscaleMode: s.grayscaleMode,
      rotation: s.rotation,
      autoSaveEnabled: s.autoSaveEnabled,
      autoSaveIntervalSec: s.autoSaveIntervalSec,
      timelapseRecording: s.timelapseRecording,
      timelapseRootDir: s.timelapseRootDir,
      timelapseCount: s.timelapseFrames.length,
      performanceMode: s.performanceMode,
      referenceWindowOpen: s.referenceWindowOpen,
      notesPanelOpen: s.notesPanelOpen,
      pendingSceneTasks: countPendingTasks(s.sceneNotes),
      showBrushSizeHud: s.showBrushSizeHud,
      canUndo: s.undoStack.length > 0,
      canRedo: s.redoStack.length > 0
    }))
  );

  const {
    undo,
    redo,
    setAutoSaveEnabled,
    toggleTimelapseRecording,
    setTimelapseRootDir,
    setPerformanceMode,
    toggleReferenceWindow,
    toggleNotesPanel,
    toggleSymmetry,
    setPerspectiveMode,
    setAudioTrack,
    resetRotation,
    toggleGrid,
    toggleCameraFrame,
    toggleCameraViewMode,
    addCameraLayer,
    toggleLightTable,
    toggleOnionSkin,
    toggleGrayscaleMode,
    setHsvModalOpen,
    setLevelsModalOpen,
    setBlurModalOpen,
    setPostProcessModalOpen,
    setSettingsModalOpen,
    setShowBrushSizeHud,
    setExportModalOpen,
    setShowWelcome,
    setNewProjectModalOpen,
    resetView,
    clearCurrentFrame,
    duplicateFrameToNext,
    loadProjectData,
    addLayer,
    importArtworkLayersBatch,
    clearTimelapse,
    togglePlay
  } = useHarmonyStore.getState();

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (menuRef.current && target && !menuRef.current.contains(target)) {
        setOpenMenu(null);
      }
      if (
        target &&
        !target.closest('[data-tb-popover]') &&
        !(guidesBtnRef.current && guidesBtnRef.current.contains(target)) &&
        !strokeBtnRef.current?.contains(target) &&
        !(recBtnRef.current && recBtnRef.current.contains(target))
      ) {
        setOpenPopover(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setOpenPopover(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const toggleToolbarPopover = (kind: 'guides' | 'rec' | 'stroke', btnEl: HTMLButtonElement | null, width: number) => {
    setOpenMenu(null);
    if (openPopover?.kind === kind) {
      setOpenPopover(null);
      return;
    }
    const rect = btnEl?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setOpenPopover({ kind, left, top: rect.bottom + 4 });
  };

  const handleNewScene = () => {
    setOpenMenu(null);
    setNewProjectModalOpen(true);
  };

  const handleExportTimelapse = async () => {
    const timelapseFrames = useHarmonyStore.getState().timelapseFrames;
    if (!window.harmonyAPI || timelapseFrames.length === 0 || timelapseBusy) return;
    setTimelapseBusy(true);
    let stream: MediaStream | null = null;
    try {
      const firstImg = new Image();
      firstImg.src = timelapseFrames[0];
      await new Promise<void>((r) => {
        firstImg.onload = () => r();
        firstImg.onerror = () => r();
      });
      const canvas = document.createElement('canvas');
      canvas.width = firstImg.naturalWidth || 960;
      canvas.height = firstImg.naturalHeight || 540;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const codec = pickSupportedVideoCodec();
      stream = canvas.captureStream(0);
      let videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
      if (!videoTrack || typeof videoTrack.requestFrame !== 'function') {
        stream.getTracks().forEach((t) => t.stop());
        stream = canvas.captureStream(15);
        videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
      }
      const recorder = new MediaRecorder(stream, { mimeType: codec.mimeType, videoBitsPerSecond: 6_000_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: codec.mimeType }));
        recorder.onerror = (ev) =>
          reject(new Error(`Erro no MediaRecorder: ${(ev as ErrorEvent).message || 'falha'}`));
      });
      ctx.drawImage(firstImg, 0, 0, canvas.width, canvas.height);
      recorder.start();
      let nextTick = performance.now();
      for (let i = 0; i < timelapseFrames.length; i++) {
        if (i > 0) {
          const img = new Image();
          img.src = timelapseFrames[i];
          await new Promise<void>((r) => {
            img.onload = () => r();
            img.onerror = () => r();
          });
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        videoTrack?.requestFrame?.();
        const now = performance.now();
        nextTick = Math.max(nextTick + 66.7, now + 45);
        await new Promise((r) => setTimeout(r, Math.max(1, nextTick - now)));
      }
      await new Promise((r) => setTimeout(r, 67));
      if (recorder.state !== 'inactive') recorder.stop();
      const blob = await done;
      const buf = await blob.arrayBuffer();
      const safeName = (projectName || 'CelSketch').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const saveRes = await window.harmonyAPI.saveBinaryFile(
        `${safeName}_timelapse.${codec.ext}`,
        `${codec.label} Timelapse`,
        [codec.ext],
        new Uint8Array(buf)
      );
      if (saveRes?.error) {
        window.alert(`Erro ao salvar timelapse: ${saveRes.error}`);
      }
    } catch (err) {
      console.error('Timelapse export failed:', err);
      window.alert('Não foi possível exportar o vídeo de Timelapse.');
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
      setTimelapseBusy(false);
    }
  };

  const handleSave = async (mode: 'save' | 'saveAs') => {
    setOpenMenu(null);
    if (!window.harmonyAPI || savingRef.current) return;
    savingRef.current = true;
    try {
      const result = await saveProject(mode);
      if (result.status === 'error') window.alert('Erro ao salvar projeto: ' + result.error);
      if (result.status === 'saved' && result.recentPaths) setRecentProjects(result.recentPaths);
    } catch (err) {
      console.error(mode === 'saveAs' ? 'Save As failed:' : 'Save failed:', err);
      window.alert('Falha ao salvar o projeto.');
    } finally {
      savingRef.current = false;
    }
  };

  const restoreProjectAudio = async (sceneId: string, wasAlreadyOpen: boolean, audioTrackPath?: string | null) => {
    if (wasAlreadyOpen || !audioTrackPath || !window.harmonyAPI?.readAudioByPath) return;
    const audioRes = await window.harmonyAPI.readAudioByPath(audioTrackPath);
    if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
      const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
      if (track) {
        useHarmonyStore.getState().attachLoadedAudio(sceneId, track);
      }
    }
  };

  const handleOpen = async () => {
    setOpenMenu(null);
    if (window.harmonyAPI) {
      const res = await window.harmonyAPI.openProject();
      if (res.error) {
        window.alert(`Erro ao abrir projeto: ${res.error}`);
        return;
      }
      if (!res.canceled && (res.content || res.bytes)) {
        try {
          const parsed = await unpackProjectPayload(res);
          const loaded = loadProjectData(parsed, res.filePath || null);
          if (res.filePath) setRecentProjects(saveRecentPath(res.filePath));
          await restoreProjectAudio(loaded.sceneId, loaded.wasAlreadyOpen, parsed.audioTrackPath);
        } catch (err) {
          console.error('Failed to parse project file', err);
          window.alert('Arquivo de projeto inválido ou corrompido.');
        }
      }
    }
  };

  const handleOpenRecent = async (filePath: string) => {
    setOpenMenu(null);
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.openProjectByPath(filePath);
    if (res.error) {
      window.alert(`Não foi possível abrir o arquivo:\n${res.error}`);
      return;
    }
    if (!res.canceled && (res.content || res.bytes)) {
      try {
        const parsed = await unpackProjectPayload(res);
        const loaded = loadProjectData(parsed, filePath);
        setRecentProjects(saveRecentPath(filePath));
        await restoreProjectAudio(loaded.sceneId, loaded.wasAlreadyOpen, parsed.audioTrackPath);
      } catch (err) {
        console.error('Failed to parse recent project', err);
        window.alert('Arquivo de projeto inválido ou corrompido.');
      }
    }
  };

  const handleImportAudio = async () => {
    setOpenMenu(null);
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.importAudio();
    if (!res.canceled && res.bytes && res.name) {
      const track = await decodeAudioBufferTrack(res.bytes, res.name, res.filePath);
      if (track) {
        setAudioTrack(track);
      } else {
        window.alert('Não foi possível decodificar o arquivo de áudio selecionado.');
      }
    }
  };

  const handleImportArtwork = async () => {
    setOpenMenu(null);
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.importExternal();
    if (!res.canceled && res.bytes && res.ext && res.filePath) {
      const fileName = res.filePath.split(/[\\/]/).pop() || 'Imported';
      try {
        const items = await parseExternalArtwork(fileName, res.ext, res.bytes);
        if (items.length === 0) {
          window.alert('Nenhuma camada/imagem encontrada nesse arquivo.');
          return;
        }
        importArtworkLayersBatch(items);
      } catch (err: any) {
        console.error('Failed to import external artwork', err);
        window.alert(`Erro ao importar arquivo: ${err?.message || 'formato não suportado'}`);
      }
    }
  };

  return (
    <>
      {/* Native-style Harmony 27.1 Title + Menu Bar */}
      <div className="title-bar drag-region">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} className="no-drag" ref={menuRef}>
          <img
            src="./icon.png"
            alt="CelSketch"
            style={{ width: 18, height: 18, borderRadius: 4, objectFit: 'cover' }}
          />
          <span style={{ fontWeight: 600, color: '#e5e5e5', marginRight: 8 }}>
            CelSketch
          </span>

          {/* File Menu */}
          <TitleMenu name="file" label="Arquivo" openMenu={openMenu} setOpenMenu={setOpenMenu}>
            <button role="menuitem" className="dropdown-item" onClick={handleNewScene}>
              <span>Novo projeto</span><span style={{ color: '#888' }}>Ctrl+N</span>
            </button>
            <button role="menuitem" className="dropdown-item" onClick={handleOpen}>
              <span>Abrir projeto…</span><span style={{ color: '#888' }}>Ctrl+O</span>
            </button>
            <TitleMenu label="Projetos recentes">
              <button role="menuitem" className="dropdown-item" onClick={() => { if (window.harmonyAPI?.openLauncher) window.harmonyAPI.openLauncher(); else setShowWelcome(true); setOpenMenu(null); }}>
                <span>Ver todos os projetos…</span>
              </button>
              {recentProjects.length > 0 && <div className="dropdown-sep" />}
              {recentProjects.map(fp => (
                <button role="menuitem" key={fp} className="dropdown-item" title={fp} aria-label={fp}
                  onClick={() => handleOpenRecent(fp)}>
                  <span>{fp.split(/[\\/]/).pop() || fp}</span>
                </button>
              ))}
            </TitleMenu>
            <TitleMenu label="Importar">
              <button role="menuitem" className="dropdown-item" onClick={handleImportArtwork}>
                <span>Importar desenho…</span>
              </button>
              <button role="menuitem" className="dropdown-item" onClick={handleImportAudio}>
                <span>Importar áudio…</span>
              </button>
            </TitleMenu>
            <div className="dropdown-sep" />
            <button role="menuitem" className="dropdown-item" onClick={() => handleSave('save')}>
              <span>Salvar</span><span style={{ color: '#888' }}>Ctrl+S</span>
            </button>
            <button role="menuitem" className="dropdown-item" onClick={() => handleSave('saveAs')}>
              <span>Salvar como…</span><span style={{ color: '#888' }}>Ctrl+Shift+S</span>
            </button>
            <div className="dropdown-sep" />
            <button role="menuitem"
              className="dropdown-item"
              onClick={() => {
                setOpenMenu(null);
                setExportModalOpen(true);
              }}
            >
              <span>Exportar…</span>
            </button>
          </TitleMenu>

          {/* Edit Menu */}
          <TitleMenu name="edit" label="Editar" openMenu={openMenu} setOpenMenu={setOpenMenu}>
            <button role="menuitem"
              className="dropdown-item"
              disabled={!canUndo}
              style={{ opacity: canUndo ? 1 : 0.45 }}
              onClick={() => { undo(); setOpenMenu(null); }}
            >
              <span>Desfazer</span><span style={{ color: '#888' }}>Ctrl+Z</span>
            </button>
            <button role="menuitem"
              className="dropdown-item"
              disabled={!canRedo}
              style={{ opacity: canRedo ? 1 : 0.45 }}
              onClick={() => { redo(); setOpenMenu(null); }}
            >
              <span>Refazer</span><span style={{ color: '#888' }}>Ctrl+Shift+Z</span>
            </button>
            <div className="dropdown-sep" />
            <button role="menuitem" className="dropdown-item" onClick={() => { clearCurrentFrame(); setOpenMenu(null); }}>
              <span>Limpar quadro atual</span>
            </button>
            <button role="menuitem" className="dropdown-item" onClick={() => { duplicateFrameToNext(); setOpenMenu(null); }}>
              <span>Duplicar quadro</span><span style={{ color: '#888' }}>F6</span>
            </button>
          </TitleMenu>

          {/* View Menu */}
          <TitleMenu name="view" label="Exibir" openMenu={openMenu} setOpenMenu={setOpenMenu} width={230}>
            <button role="menuitem" className="dropdown-item" onClick={() => { setOpenMenu(null); onOpenWheel(); }}><span>Menu radial</span><span>{formatShortcutLabel(wheelKey)}</span></button>
            <TitleMenu label="Espaço de trabalho">
              {(['animation','illustration'] as const).map(space => <button role="menuitem" key={space} className="dropdown-item" onClick={() => { useStudio.getState().switchWorkspace(space); setOpenMenu(null); }}>
                <span>{space === 'animation' ? 'Animação' : 'Ilustração'}</span><span>{workspace === space && '✓'}</span>
              </button>)}
              {workspace === 'illustration' && <button className="dropdown-item" role="menuitemcheckbox" aria-checked={illustrationToolbar} onClick={()=>{
                remember('illustrationToolbar', !illustrationToolbar);
                setIllustrationToolbar(!illustrationToolbar); setOpenMenu(null);
              }}><span>Barra de ações</span><span>{illustrationToolbar && '✓'}</span></button>}
            </TitleMenu>
            <TitleMenu label="Guias e animação">
              <button role="menuitem" className="dropdown-item" onClick={() => { toggleOnionSkin(); setOpenMenu(null); }}>
                <span>Onion Skin</span><span>{onionSkin ? '✓' : ''}</span>
              </button>
              <button role="menuitem" className="dropdown-item" onClick={() => { toggleLightTable(); setOpenMenu(null); }}>
                <span>Light Table</span><span>{lightTable ? '✓' : ''}</span>
              </button>
              <button role="menuitem" className="dropdown-item" onClick={() => { toggleGrid(); setOpenMenu(null); }}>
                <span>Grade 12-Field</span><span>{showGrid ? '✓' : ''}</span>
              </button>
              <button role="menuitem" className="dropdown-item" onClick={() => { toggleSymmetry(); setOpenMenu(null); }}>
                <span>Simetria Vertical</span><span>{symmetryMode === 'vertical' ? '✓' : ''}</span>
              </button>
              <button role="menuitem"
                className="dropdown-item"
                onClick={() => {
                  setPerspectiveMode(((perspectiveMode + 1) % 5) as 0 | 1 | 2 | 3 | 4);
                  setOpenMenu(null);
                }}
              >
                <span>Régua de Perspectiva</span>
                <span style={{ color: perspectiveMode > 0 ? '#60a5fa' : '#888' }}>
                  {perspectiveMode === 0 ? 'Off' : perspectiveMode === 4 ? 'Fisheye' : `${perspectiveMode}P`}
                </span>
              </button>
              <div className="dropdown-sep" />
              <button role="menuitem" className="dropdown-item" onClick={() => { toggleCameraFrame(); setOpenMenu(null); }}>
                <span>Moldura de Câmera</span><span>{showCameraFrame ? '✓' : ''}</span>
              </button>
            </TitleMenu>
            <TitleMenu label="Referências e notas">
              <button role="menuitem" className="dropdown-item" data-action="reference" onClick={() => { window.dispatchEvent(new Event('celsketch:edit-study')); setOpenMenu(null); }}>{hasStudy ? 'Editar referência 3D…' : 'Adicionar referência 3D…'}</button>
              <button role="menuitem" className="dropdown-item" onClick={() => { toggleReferenceWindow(); setOpenMenu(null); }}>
                <span>Janela de Referência (Cena)</span><span>{referenceWindowOpen ? '✓' : ''}</span>
              </button>
              <button role="menuitem" className="dropdown-item" onClick={() => { toggleNotesPanel(); setOpenMenu(null); }}>
                <span>Checklist &amp; Anotações (Alt+N)</span><span>{notesPanelOpen ? '✓' : ''}</span>
              </button>
            </TitleMenu>
            <button role="menuitem" className="dropdown-item" onClick={() => { toggleGrayscaleMode(); setOpenMenu(null); }}>
              <span>Conferir valores (Ctrl+Y)</span><span>{grayscaleMode ? '✓' : ''}</span>
            </button>
            <div className="dropdown-sep" />
            <button role="menuitem" className="dropdown-item" onClick={() => { resetView(); setOpenMenu(null); }}>
              <span>Restaurar visualização</span><span style={{ color: '#888' }}>5</span>
            </button>
            <button role="menuitem" className="dropdown-item" onClick={() => { resetRotation(); setOpenMenu(null); }}>
              <span>Zerar Rotação</span><span style={{ color: '#888' }}>0°</span>
            </button>
            <button role="menuitemcheckbox" data-action="theme" aria-checked={document.documentElement.dataset.theme === 'light'}
              className="dropdown-item" onClick={() => { toggleTheme(); setOpenMenu(null); }}>
              <span>Tema claro</span><span>{document.documentElement.dataset.theme === 'light' && '✓'}</span>
            </button>
          </TitleMenu>

          {/* Insert / Scene Menu */}
          <TitleMenu name="insert" label="Inserir" openMenu={openMenu} setOpenMenu={setOpenMenu} width={215}>
            <button role="menuitem" className="dropdown-item" onClick={() => { addLayer(); setOpenMenu(null); }}>
              <span>Nova Camada de Desenho</span><span style={{ color: '#888' }}>Ctrl+R</span>
            </button>
            <button role="menuitem" className="dropdown-item" onClick={() => { addCameraLayer(); setOpenMenu(null); }}>
              <span>Câmera 2D Animável</span><span style={{ color: '#888' }}>{hasCameraLayer ? 'Selecionar' : '+'}</span>
            </button>
            <div className="dropdown-sep" />
            <button role="menuitem" className="dropdown-item" onClick={() => { togglePlay(); setOpenMenu(null); }}>
              <span>Reproduzir / parar</span><span style={{ color: '#888' }}>Shift+Space</span>
            </button>
          </TitleMenu>

          {/* Filtros & Efeitos Menu */}
          <TitleMenu name="filters" label="Filtros" openMenu={openMenu} setOpenMenu={setOpenMenu} width={260}>
            <button role="menuitem" className="dropdown-item" onClick={() => { setHsvModalOpen(true); setOpenMenu(null); }}>
              <span>Matiz / Saturação / Luminosidade...</span><span style={{ color: '#888' }}>Ctrl+U</span>
            </button>
            <button role="menuitem" className="dropdown-item" onClick={() => { setLevelsModalOpen(true); setOpenMenu(null); }}>
              <span>Níveis / Brilho & Contraste...</span><span style={{ color: '#888' }}>Ctrl+L</span>
            </button>
            <button role="menuitem" className="dropdown-item" onClick={() => { setBlurModalOpen(true); setOpenMenu(null); }}>
              <span>Desfoque (Movimento / Gaussiano / Radial)...</span><span style={{ color: '#888' }}>Ctrl+Shift+B</span>
            </button>
            <div className="dropdown-sep" />
            <button role="menuitem" className="dropdown-item" onClick={() => { setPostProcessModalOpen(true); setOpenMenu(null); }}>
              <span>Pós-Produção (Look de Anime)...</span>
              <span style={{ color: postProcessActive ? '#60a5fa' : '#888', fontWeight: postProcessActive ? 600 : 400 }}>
                {postProcessActive ? 'ON' : 'FX'}
              </span>
            </button>
          </TitleMenu>

          {/* Opções / Preferences Menu */}
          <TitleMenu name="options" label="Opções" openMenu={openMenu} setOpenMenu={setOpenMenu} width={250}>
            <button role="menuitem" className="dropdown-item" onClick={() => { setSettingsModalOpen(true); setOpenMenu(null); }}>
              <span>Configurações e Atalhos...</span><span style={{ color: '#60a5fa' }}>⚙</span>
            </button>
            <div className="dropdown-sep" />
            <button role="menuitem" className="dropdown-item" onClick={() => { setShowBrushSizeHud(!showBrushSizeHud); setOpenMenu(null); }}>
              <span>Feedback Visual do Pincel</span><span>{showBrushSizeHud ? '✓' : ''}</span>
            </button>
            <button role="menuitem" className="dropdown-item" onClick={() => { setAutoSaveEnabled(!autoSaveEnabled); setOpenMenu(null); }}>
              <span>Auto-Save ({autoSaveIntervalSec}s)</span><span>{autoSaveEnabled ? '✓' : ''}</span>
            </button>
            <div className="dropdown-sep" />
            <TitleMenu label="Desempenho">
              <button role="menuitem" className="dropdown-item" onClick={() => { setPerformanceMode('auto'); setOpenMenu(null); }}>
                <span>Auto (Recomendado)</span><span>{performanceMode === 'auto' ? '●' : ''}</span>
              </button>
              <button role="menuitem" className="dropdown-item" onClick={() => { setPerformanceMode('eco'); setOpenMenu(null); }}>
                <span>Eco (PC Fraco / Leve)</span><span>{performanceMode === 'eco' ? '●' : ''}</span>
              </button>
              <button role="menuitem" className="dropdown-item" onClick={() => { setPerformanceMode('ultra'); setOpenMenu(null); }}>
                <span>Ultra (Máxima Definição)</span><span>{performanceMode === 'ultra' ? '●' : ''}</span>
              </button>
            </TitleMenu>
            <div className="dropdown-sep" />
            <button role="menuitem"
              className="dropdown-item"
              onClick={() => {
                setOpenMenu(null);
                window.harmonyAPI?.openLauncher?.();
              }}
            >
              <span>CelSketch Launcher / Atualizações</span>
            </button>
          </TitleMenu>
        </div>

        {/* Center Scene Title */}
        <div className="scene-title" style={{ fontSize: 11.5, color: '#999' }}>
          {projectName}.celsketch — {canvasWidth}×{canvasHeight}
        </div>

        {/* Windows Window Controls + Launcher / Update Pill */}
        <div style={{ display: 'flex', alignItems: 'center' }} className="no-drag">
          <button
            onClick={() => window.harmonyAPI?.openLauncher?.()}
            title={
              availableUpdateVer
                ? `Nova versão v${availableUpdateVer} disponível — clique para abrir o Launcher e atualizar`
                : 'Abrir CelSketch Launcher / Verificar Atualizações'
            }
            style={{
              height: 20,
              marginRight: 8,
              padding: '0 8px',
              borderRadius: 99,
              border: availableUpdateVer ? '1px solid rgba(56, 189, 248, 0.5)' : '1px solid rgba(255,255,255,0.1)',
              background: availableUpdateVer ? 'rgba(14, 165, 233, 0.22)' : 'rgba(255,255,255,0.04)',
              color: availableUpdateVer ? '#7dd3fc' : '#9ca3af',
              fontSize: 10,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4
            }}
          >
            <Download size={10} />
            <span>
              {availableUpdateVer
                ? `Atualizar v${availableUpdateVer}`
                : appVersion
                ? `Launcher • v${appVersion}`
                : 'Launcher'}
            </span>
          </button>
          <button className="win-ctrl-btn" onClick={() => window.harmonyAPI?.minimize()} title="Minimize">
            <Minus size={13} />
          </button>
          <button className="win-ctrl-btn" onClick={() => window.harmonyAPI?.maximize()} title="Maximize">
            <Square size={11} />
          </button>
          <button className="win-ctrl-btn close" onClick={() => window.harmonyAPI?.close()} title="Close">
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Top Quick Toolbar (clean, uncluttered) */}
      {(workspace === 'animation' || illustrationToolbar) && <div className="top-toolbar action-strip" role="group" aria-label="Ações da área de trabalho">
        <button className="icon-btn" onClick={() => setExportModalOpen(true)} title="Exportar Animação / Imagem">
          <Download size={14} />
          <span>Exportar</span>
        </button>

        <div className="action-cluster" role="group" aria-label="Histórico">
  <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Desfazer (Ctrl+Z)">
            <Undo2 size={14} />
          </button>
          <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Refazer (Ctrl+Shift+Z)">
            <Redo2 size={14} />
          </button>
        </div>

        {/* Compact Guides Dropdown (Grid, Perspective, Symmetry) */}
        <button
          ref={guidesBtnRef}
          aria-expanded={openPopover?.kind === 'guides'}
          className={`icon-btn ${showGrid || perspectiveMode > 0 || symmetryMode === 'vertical' || openPopover?.kind === 'guides' ? 'active' : ''}`}
          onClick={() => toggleToolbarPopover('guides', guidesBtnRef.current, 215)}
          title="Guias de Desenho (Grade 12-Field, Perspectiva, Simetria)"
          style={{ gap: 3 }}
        >
          <Grid3X3 size={13} />
          <span>Guias</span>
          <ChevronDown size={11} style={{ opacity: 0.7 }} />
        </button>

        {workspace === 'animation' && <button
          className={`icon-btn ${hasCameraLayer ? (cameraViewMode ? 'active' : '') : showCameraFrame ? 'active' : ''}`}
          onClick={() => {
            if (hasCameraLayer) toggleCameraViewMode();
            else addCameraLayer();
          }}
          aria-pressed={hasCameraLayer ? cameraViewMode : undefined}
          title={
            hasCameraLayer
              ? cameraViewMode
                ? 'Sair da Visão da Câmera'
                : 'Ver pela Câmera 2D'
              : 'Adicionar Câmera 2D Animável à cena'
          }
        >
          <Camera size={13} />
          <span>{hasCameraLayer ? (cameraViewMode ? 'Câmera ON' : 'Câmera') : 'Câmera'}</span>
        </button>}

        <div className="action-cluster" role="group" aria-label="Apoio à cena">
          <button
            className="action-disclosure"
            aria-expanded={supportExpanded}
            aria-controls="scene-support"
            aria-label="Referências e notas"
            title={supportExpanded ? 'Recolher referências e notas' : 'Mostrar referências e notas'}
            onClick={() => setSupportExpanded(value => !value)}
          >
            <ChevronDown size={14} />
          </button>
          <div id="scene-support" className="action-fold" aria-hidden={!supportExpanded}>
            <div>
              <button
                className={`icon-btn ${referenceWindowOpen ? 'active' : ''}`}
                onClick={toggleReferenceWindow}
                aria-pressed={referenceWindowOpen}
                data-ref-btn="true"
                title="Prancheta de Referência desta cena (salva dentro do arquivo .celsketch — Imagens, GIFs, MP4, Notas e Multi-Monitor)"
              >
                <span>Ref</span>
              </button>

              <button
                className={`icon-btn ${notesPanelOpen ? 'active' : ''}`}
                onClick={toggleNotesPanel}
                aria-pressed={notesPanelOpen}
                data-notes-btn="true"
                style={{ gap: 4 }}
                title="Checklist & Anotações da Cena e Gerais (Alt+N)"
              >
                <CheckSquare size={12} />
                <span>Notas</span>
                {pendingSceneTasks > 0 && (
                  <span className="action-count">
                    {pendingSceneTasks}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>

        {postProcessActive && (
          <button
            className={`icon-btn ${postProcessModalOpen ? 'active' : ''}`}
            onClick={() => setPostProcessModalOpen(!postProcessModalOpen)}
            data-effect="true"
            title="Pós-Produção ativa — clique para ajustar"
          >
            <Sparkles size={12} />
            <span>Pós-Prod</span>
          </button>
        )}

        {Math.round(rotation) !== 0 && (
          <button
            className="icon-btn active"
            onClick={resetRotation}
            title="Zerar Rotação da Tela (0°)"
          >
            <span>{Math.round(rotation)}°</span>
          </button>
        )}

        <div className="tb-sep" />

        <button className="icon-btn" ref={strokeBtnRef} aria-expanded={openPopover?.kind === 'stroke'}
          title="Ajustes de traço" onClick={() => toggleToolbarPopover('stroke',strokeBtnRef.current,215)}>
          <WorkspacePen size={14}/> Traço <ChevronDown size={11}/>
        </button>
        <div style={{ flex: 1, minWidth: 8 }} />

        {/* Unified Single REC Dropdown Button */}
        <button
          ref={recBtnRef}
          aria-expanded={openPopover?.kind === 'rec'}
          className={`icon-btn ${timelapseRecording || openPopover?.kind === 'rec' ? 'active' : ''}`}
          onClick={() => toggleToolbarPopover('rec', recBtnRef.current, 250)}
          data-recording={timelapseRecording}
          title="Gravação de Processo / Timelapse (Auto-Rec)"
        >
          <span>{timelapseRecording ? '● REC' : '○ REC'}</span>
          {timelapseCount > 0 && (
            <span className="action-count">
              {timelapseCount}
            </span>
          )}
          <ChevronDown size={11} style={{ opacity: 0.75 }} />
        </button>

        <button
          className="icon-btn"
          onClick={() => setSettingsModalOpen(true)}
          title="Configurações e Atalhos do Teclado"
        >
          <Settings size={14} />
        </button>
      </div>}

      <TitleBarPopovers
        openPopover={openPopover}
        onClose={() => setOpenPopover(null)}
        showGrid={showGrid}
        symmetryMode={symmetryMode}
        perspectiveMode={perspectiveMode}
        onToggleGrid={toggleGrid}
        onToggleSymmetry={toggleSymmetry}
        onSetPerspectiveMode={setPerspectiveMode}
        timelapseRecording={timelapseRecording}
        timelapseRootDir={timelapseRootDir}
        timelapseCount={timelapseCount}
        timelapseBusy={timelapseBusy}
        onToggleRecording={toggleTimelapseRecording}
        onSetTimelapseRootDir={setTimelapseRootDir}
        onExportTimelapse={handleExportTimelapse}
        onClearTimelapse={clearTimelapse}
      />
    </>
  );
};
