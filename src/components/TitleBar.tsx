import { LayoutDialog } from './LayoutDialog';
import { Check,PanelTop } from 'lucide-react';
import { useMenuCommands } from './useCommandShortcuts';
import { names, panels, useLayoutStore,type ProfileEdit } from '../store/panelLayout';
import './TopToolbar.css';
import { RecentProjectsDialog } from './RecentProjectsDialog';
import { TitleMenu } from './TitleMenu';
import { CommandPalette } from './CommandPalette';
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
  CheckSquare
} from 'lucide-react';
import { TitleBarPopovers } from './TitleBarPopovers';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { hasActivePostProcess } from '../utils/postProcessUtils';
import { parseExternalArtwork } from '../utils/importer';
import { exportInfiniteView } from '../utils/exportInfiniteView';

import { decodeAudioBufferTrack } from '../utils/appUtils';
import { unpackProjectPayload } from '../utils/projectCodec';
import { countPendingTasks } from '../utils/notesUtils';
import { loadRecentPaths, saveProject, saveRecentPath } from '../utils/projectSave';
import { useStudio } from '../store/illustration';

import { formatShortcutLabel } from '../utils/shortcuts';

export const TitleBar: React.FC<{
  onOpenWheel: () => void;
  onToggleFocus: () => void;
  commandsBlocked: boolean;
}> = ({ onOpenWheel, onToggleFocus, commandsBlocked }) => {
  const [supportExpanded, setSupportExpanded] = useState(true);
  const shortcuts = useHarmonyStore(s => s.customShortcuts);
  const hasStudy = useHarmonyStore(s => Boolean(s.study));
  const [editingLayout,setEditingLayout] = useState<ProfileEdit>();
  const profiles=useLayoutStore(s=>s.profiles);
  const activeLayout=useLayoutStore(s=>s.active);
  const saveError=useLayoutStore(s=>s.saveError);
  const editLayout=(operation:ProfileEdit)=>{ setOpenMenu(null); setEditingLayout(operation) };
  const workspace = useStudio(s => s.workspace);
  const toolbar=useLayoutStore(s=>s[workspace].toolbar ?? (workspace==='animation'));
  const toggleToolbar=()=>{
    useLayoutStore.getState().update(workspace,l=>({...l,toolbar:!toolbar}));
    setOpenMenu(null);
  };
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openPopover, setOpenPopover] = useState<{ kind: 'guides' | 'rec' | 'stroke'; left: number; top: number } | null>(null);
  const [recentProjects, setRecentProjects] = useState<string[]>(() => loadRecentPaths());
  const [showRecents, setShowRecents] = useState(false);
  const [recProgress, setRecProgress] = useState<number | null>(null);
  const timelapseBusy = recProgress !== null;
  const layoutRef = useRef<HTMLDivElement>(null);

  const hidden = useLayoutStore(s=>s[workspace].hidden);
  const postVisible = useLayoutStore(s=>!s[workspace].hidden.includes('post') &&
    s[workspace].groups.some(g=>g.active==='post'));
  const showPost = (visible:boolean)=>useLayoutStore.getState().reveal(workspace,'post',!visible);
  const menuRef = useRef<HTMLDivElement>(null);
  const guidesBtnRef = useRef<HTMLButtonElement>(null);
  const strokeBtnRef = useRef<HTMLButtonElement>(null);
  const recBtnRef = useRef<HTMLButtonElement>(null);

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
    infiniteCanvas,
    canvasWidth,
    canvasHeight,
    showGrid,
    perspectiveMode,
    symmetryMode,
    showCameraFrame,
    showSafeArea,
    cameraViewMode,
    hasCameraLayer,
    postProcessActive,
    lightTable,
    onionSkin,
    rotation,
    autoSaveEnabled,
    autoSaveIntervalSec,
    timelapseRecording,
    timelapseRootDir,
    timelapseCount,
    referenceWindowOpen,
    notesPanelOpen,
    pendingSceneTasks,
    canUndo,
    canRedo
  } = useHarmonyStore(
    useShallow((s) => ({
      projectName: s.projectName,
      projectPath: s.projectPath,
      infiniteCanvas: s.infiniteCanvas,
      canvasWidth: s.canvasWidth,
      canvasHeight: s.canvasHeight,
      showGrid: s.showGrid,
      perspectiveMode: s.perspectiveMode,
      symmetryMode: s.symmetryMode,
      showCameraFrame: s.showCameraFrame,
      showSafeArea: s.showSafeArea,
      cameraViewMode: s.cameraViewMode,
      hasCameraLayer: s.layers.some((l) => l.type === 'camera' && l.visible),
      postProcessActive: hasActivePostProcess(s.postProcess),
      lightTable: s.lightTable,
      onionSkin: s.onionSkin,
      rotation: s.rotation,
      autoSaveEnabled: s.autoSaveEnabled,
      autoSaveIntervalSec: s.autoSaveIntervalSec,
      timelapseRecording: s.timelapseRecording,
      timelapseRootDir: s.timelapseRootDir,
      timelapseCount: s.timelapseFrames.length,
      referenceWindowOpen: s.referenceWindowOpen,
      notesPanelOpen: s.notesPanelOpen,
      pendingSceneTasks: countPendingTasks(s.sceneNotes),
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
    toggleReferenceWindow,
    toggleNotesPanel,
    toggleSymmetry,
    setPerspectiveMode,
    setAudioTrack,
    resetRotation,
    toggleGrid,
    toggleCameraFrame,
    toggleSafeArea,
    toggleCameraViewMode,
    addCameraLayer,
    toggleLightTable,
    toggleOnionSkin,
    setHsvModalOpen,
    setLevelsModalOpen,
    setBlurModalOpen,
    setSettingsModalOpen,
    setExportModalOpen,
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
      if (menuRef.current && target && !menuRef.current.contains(target) && !layoutRef.current?.contains(target)) {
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

  const handleExportTimelapse = async (files?: File[]) => {
    const frames = files ?? useHarmonyStore.getState().timelapseFrames;
    if (!window.harmonyAPI || !frames.length || timelapseBusy) return;
    setRecProgress(0);
    try {
      const { encodeTimelapse } = await import('../utils/encodeTimelapse');
      const bytes = await encodeTimelapse(frames, setRecProgress);
      const safeName = (projectName || 'CelSketch').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const result = await window.harmonyAPI.saveBinaryFile(
        safeName + '_timelapse.mp4', 'Timelapse MP4', ['mp4'], bytes
      );
      if (result?.error) window.alert('Erro ao salvar o vídeo: ' + result.error);
    } catch (error) {
      console.error('Timelapse export failed:', error);
      window.alert(error instanceof Error && error.message.startsWith('Não foi possível ler')
        ? error.message : 'Falha ao gerar o MP4. As imagens foram preservadas. Tente novamente com a sequência salva.');
    } finally {
      setRecProgress(null);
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
        setShowRecents(false);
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

  const bindCommand=useMenuCommands(commandsBlocked || showRecents,()=>{setOpenMenu(null);setOpenPopover(null)});
  // Search-only commands use the same binding, validation and dispatch as menus.
  bindCommand('menu:search','Pesquisar comandos',()=>window.dispatchEvent(new Event('celsketch:open-search')));
  bindCommand('menu:invert','Inverter seleção',()=>useHarmonyStore.getState().requestInvertSelection());
  bindCommand('menu:clipping','Máscara de recorte',()=>{
    const state=useHarmonyStore.getState();
    state.toggleLayerClippingMask(state.activeLayerId);
  });
  bindCommand('menu:next','Próximo quadro',()=>useHarmonyStore.getState().nextFrame());
  bindCommand('menu:previous','Quadro anterior',()=>useHarmonyStore.getState().prevFrame());
  bindCommand('menu:extend','Estender exposição',()=>useHarmonyStore.getState().extendExposureF5());
  bindCommand('menu:reduce','Reduzir exposição',()=>useHarmonyStore.getState().reduceExposureShiftF5());
  bindCommand('menu:gray','Escala de cinza',()=>useHarmonyStore.getState().toggleGrayscaleMode());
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
            <TitleMenu label="Projetos">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:new', 'Novo projeto', handleNewScene)}>
                <span>Novo projeto</span><span style={{ color: '#888' }}>Ctrl+N</span>
              </button>
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:open', 'Abrir projeto…', handleOpen)}>
                <span>Abrir projeto…</span><span style={{ color: '#888' }}>Ctrl+O</span>
              </button>
            </TitleMenu>
            <TitleMenu label="Projetos recentes">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:recent', 'Ver todos os projetos…', () => { setOpenMenu(null); setShowRecents(true); })}>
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
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:artwork', 'Importar desenho…', handleImportArtwork)}>
                <span>Importar desenho…</span>
              </button>
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:audio', 'Importar áudio…', handleImportAudio)}>
                <span>Importar áudio…</span>
              </button>
            </TitleMenu>

            <TitleMenu label="Salvar e exportar">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:save', 'Salvar', () => handleSave('save'))}>
                <span>Salvar</span><span style={{ color: '#888' }}>Ctrl+S</span>
              </button>
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:saveAs', 'Salvar como…', () => handleSave('saveAs'))}>
                <span>Salvar como…</span><span style={{ color: '#888' }}>Ctrl+Shift+S</span>
              </button>
              <div className="dropdown-sep" />
              <button role="menuitem"
                className="dropdown-item"
                {...bindCommand('menu:export', 'Exportar…', () => {
                  setOpenMenu(null);
                  setExportModalOpen(true);
                })}
              >
                <span>Exportar…</span>
              </button>
              {infiniteCanvas && (
                <button role="menuitem" className="dropdown-item"
                  {...bindCommand('menu:exportView', 'Exportar área visível em PNG…', () => {
                    setOpenMenu(null);
                    void exportInfiniteView(projectName);
                  })}>
                  <span>Exportar área visível em PNG…</span>
                </button>
              )}
            </TitleMenu>
          </TitleMenu>

          {/* Edit Menu */}
          <TitleMenu name="edit" label="Editar" openMenu={openMenu} setOpenMenu={setOpenMenu}>
            <TitleMenu label="Histórico">
              <button role="menuitem"
                className="dropdown-item"
                disabled={!canUndo}
                style={{ opacity: canUndo ? 1 : 0.45 }}
                {...bindCommand('menu:undo', 'Desfazer', () => { undo(); setOpenMenu(null); }, !canUndo)}
              >
                <span>Desfazer</span><span style={{ color: '#888' }}>Ctrl+Z</span>
              </button>
              <button role="menuitem"
                className="dropdown-item"
                disabled={!canRedo}
                style={{ opacity: canRedo ? 1 : 0.45 }}
                {...bindCommand('menu:redo', 'Refazer', () => { redo(); setOpenMenu(null); }, !canRedo)}
              >
                <span>Refazer</span><span style={{ color: '#888' }}>Ctrl+Shift+Z</span>
              </button>
            </TitleMenu>

            <TitleMenu label="Quadros">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:clear', 'Limpar quadro atual', () => { clearCurrentFrame(); setOpenMenu(null); })}>
                <span>Limpar quadro atual</span>
              </button>
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:duplicate', 'Duplicar quadro', () => { duplicateFrameToNext(); setOpenMenu(null); })}>
                <span>Duplicar quadro</span><span style={{ color: '#888' }}>F6</span>
              </button>
            </TitleMenu>
          </TitleMenu>

          {/* View Menu */}
          <TitleMenu name="view" label="Exibir" openMenu={openMenu} setOpenMenu={setOpenMenu} width={254}>
            <TitleMenu label="Painéis">
            <button className="dropdown-item" role="menuitemcheckbox" aria-checked={toolbar}
              {...bindCommand('menu:toolbar','Barra de ações',toggleToolbar)}>
              <span>Barra de ações</span><span aria-hidden="true">{toolbar&&'✓'}</span>
            </button>

              {panels.map(id=><button key={id} data-panel-toggle={id} role="menuitemcheckbox"
                className="dropdown-item" aria-checked={!hidden.includes(id)}
                {...bindCommand('panel:'+id, names[id], ()=>useLayoutStore.getState().reveal(workspace,id,!hidden.includes(id)))}>
                <span>{names[id]}</span><span>{!hidden.includes(id)&&'✓'}</span>
              </button>)}
            </TitleMenu>

            <TitleMenu label="Guias e animação">
              <button role="menuitemcheckbox" aria-checked={onionSkin} className="dropdown-item" {...bindCommand('menu:toggle_onion', 'Onion Skin', () => { toggleOnionSkin(); setOpenMenu(null); }, false, 'toggle_onion')}>
                <span>Onion Skin</span><span>{onionSkin ? '✓' : ''}</span>
              </button>
              <button role="menuitemcheckbox" aria-checked={lightTable} className="dropdown-item" {...bindCommand('menu:toggle_light_table', 'Light Table', () => { toggleLightTable(); setOpenMenu(null); }, false, 'toggle_light_table')}>
                <span>Light Table</span><span>{lightTable ? '✓' : ''}</span>
              </button>
              <button role="menuitemcheckbox" aria-checked={showGrid} className="dropdown-item" {...bindCommand('menu:grid', 'Grade 12-Field', () => { toggleGrid(); setOpenMenu(null); })}>
                <span>Grade 12-Field</span><span>{showGrid ? '✓' : ''}</span>
              </button>
              <button role="menuitemcheckbox" aria-checked={symmetryMode === 'vertical'} className="dropdown-item" {...bindCommand('menu:symmetry', 'Simetria Vertical', () => { toggleSymmetry(); setOpenMenu(null); })}>
                <span>Simetria Vertical</span><span>{symmetryMode === 'vertical' ? '✓' : ''}</span>
              </button>
              <button role="menuitem"
                className="dropdown-item"
                {...bindCommand('menu:perspective', 'Régua de Perspectiva', () => {
                  setPerspectiveMode(((perspectiveMode + 1) % 5) as 0 | 1 | 2 | 3 | 4);
                  setOpenMenu(null);
                })}
              >
                <span>Régua de Perspectiva</span>
                <span style={{ color: perspectiveMode > 0 ? '#60a5fa' : '#888' }}>
                  {perspectiveMode === 0 ? 'Off' : perspectiveMode === 4 ? 'Fisheye' : `${perspectiveMode}P`}
                </span>
              </button>
              <div className="dropdown-sep" />
              <button role="menuitemcheckbox" aria-checked={showCameraFrame} className="dropdown-item" {...bindCommand('menu:cameraFrame', 'Moldura de Câmera', () => { toggleCameraFrame(); setOpenMenu(null); })}>
                <span>Moldura de Câmera</span><span>{showCameraFrame ? '✓' : ''}</span>
              </button>
              <button role="menuitemcheckbox" className="dropdown-item"
                disabled={infiniteCanvas} aria-checked={!infiniteCanvas && showSafeArea}
                {...bindCommand('menu:safeArea', 'Área segura (90%)', () => {
                  toggleSafeArea();
                  setOpenMenu(null);
                }, infiniteCanvas)}>
                <span>Área segura (90%)</span><span aria-hidden="true">{!infiniteCanvas && showSafeArea ? '✓' : ''}</span>
              </button>
            </TitleMenu>
            <TitleMenu label="Referências e notas">
              <button role="menuitem" className="dropdown-item" data-action="reference" {...bindCommand('menu:study', 'Referência 3D', () => { window.dispatchEvent(new Event('celsketch:edit-study')); setOpenMenu(null); })}>{hasStudy ? 'Editar referência 3D…' : 'Adicionar referência 3D…'}</button>
              <button role="menuitemcheckbox" aria-checked={referenceWindowOpen} className="dropdown-item" {...bindCommand('menu:toggle_ref', 'Janela de Referência (Cena)', () => { toggleReferenceWindow(); setOpenMenu(null); }, false, 'toggle_ref')}>
                <span>Janela de Referência (Cena)</span><span>{referenceWindowOpen ? '✓' : ''}</span>
              </button>
              <button role="menuitemcheckbox" aria-checked={notesPanelOpen} className="dropdown-item" {...bindCommand('menu:toggle_notes', 'Notas', () => { toggleNotesPanel(); setOpenMenu(null); }, false, 'toggle_notes')}>
                <span>Notas ({formatShortcutLabel(shortcuts.toggle_notes)})</span><span>{notesPanelOpen ? '✓' : ''}</span>
              </button>
            </TitleMenu>
            <TitleMenu label="Navegação">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:tool_wheel', 'Menu radial', () => { setOpenMenu(null); onOpenWheel(); }, false, 'tool_wheel')}><span>Menu radial</span><span>{formatShortcutLabel(shortcuts.tool_wheel)}</span></button>
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:reset_view', 'Restaurar visualização', () => { resetView(); setOpenMenu(null); }, false, 'reset_view')}>
                <span>Restaurar visualização</span><span style={{ color: '#888' }}>{formatShortcutLabel(shortcuts.reset_view)}</span>
              </button>
            </TitleMenu>
          </TitleMenu>

          {/* Insert / Scene Menu */}
          <TitleMenu name="insert" label="Inserir" openMenu={openMenu} setOpenMenu={setOpenMenu} width={215}>
            <TitleMenu label="Camadas e câmera">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:layer', 'Nova Camada de Desenho', () => { addLayer(); setOpenMenu(null); })}>
                <span>Nova Camada de Desenho</span><span style={{ color: '#888' }}>Ctrl+R</span>
              </button>
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:camera', 'Câmera 2D Animável', () => { addCameraLayer(); setOpenMenu(null); })}>
                <span>Câmera 2D Animável</span><span style={{ color: '#888' }}>{hasCameraLayer ? 'Selecionar' : '+'}</span>
              </button>
            </TitleMenu>

            <TitleMenu label="Reprodução">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:toggle_play', 'Reproduzir / parar', () => { togglePlay(); setOpenMenu(null); }, false, 'toggle_play')}>
                <span>Reproduzir / parar</span><span style={{ color: '#888' }}>{formatShortcutLabel(shortcuts.toggle_play)}</span>
              </button>
            </TitleMenu>
          </TitleMenu>

          {/* Filtros & Efeitos Menu */}
          <TitleMenu name="filters" label="Filtros" openMenu={openMenu} setOpenMenu={setOpenMenu} width={260}>
            <TitleMenu label="Cor e luz">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:hsv', 'Matiz e saturação…', () => { setHsvModalOpen(true); setOpenMenu(null); })}>
                <span>Matiz e saturação…</span><span className="filter-shortcut">Ctrl+U</span>
              </button>
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:levels', 'Níveis…', () => { setLevelsModalOpen(true); setOpenMenu(null); })}>
                <span>Níveis…</span><span className="filter-shortcut">Ctrl+L</span>
              </button>
            </TitleMenu>
            <TitleMenu label="Efeitos">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:blur', 'Desfoque…', () => { setBlurModalOpen(true); setOpenMenu(null); })}>
                <span>Desfoque…</span><span className="filter-shortcut">Ctrl+Shift+B</span>
              </button>

              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:post', 'Pós-produção', () => { showPost(true); setOpenMenu(null); })}>
                <span>Pós-produção</span>
                <span style={{ color: postProcessActive ? '#60a5fa' : '#888', fontWeight: postProcessActive ? 600 : 400 }}>
                  {postProcessActive ? 'Ativa' : ''}
                </span>
              </button>
            </TitleMenu>
          </TitleMenu>

          <TitleMenu name="options" label="Opções" openMenu={openMenu} setOpenMenu={setOpenMenu} width={260}>
            <TitleMenu label="Preferências">
              <button role="menuitem" className="dropdown-item" {...bindCommand('menu:settings', 'Configurações e atalhos…', () => { setSettingsModalOpen(true); setOpenMenu(null); })}>
                <span>Configurações e atalhos…</span>
              </button>
              <button role="menuitemcheckbox" aria-checked={autoSaveEnabled} className="dropdown-item"
                {...bindCommand('menu:autoSave', 'Salvamento automático', () => { setAutoSaveEnabled(!autoSaveEnabled); setOpenMenu(null); })}>
                <span>Salvamento automático ({autoSaveIntervalSec} s)</span>
                <span aria-hidden="true">{autoSaveEnabled && '✓'}</span>
              </button>
            </TitleMenu>
          </TitleMenu>
        </div>

        {/* Center Scene Title */}
        <div className="scene-title" style={{ fontSize: 11.5, color: '#999' }}>
          {projectName}.celsketch — {infiniteCanvas ? 'Tela infinita' : canvasWidth+'×'+canvasHeight}
        </div>

        <div className="no-drag" style={{display:'flex',alignItems:'center'}}>
          <CommandPalette blocked={commandsBlocked || showRecents}
            prepare={()=>{setOpenMenu(null);setOpenPopover(null)}}
            wheel={onOpenWheel} focus={onToggleFocus}/>
          <div ref={layoutRef} className="layout-trigger">
            <TitleMenu name="layout" label="Layout" openMenu={openMenu} setOpenMenu={setOpenMenu} width={224}>
              {(['animation','illustration'] as const).map(space => <button role="menuitemradio" key={space}
                aria-checked={!activeLayout&&workspace===space} data-layout-id={space}
                className="dropdown-item" {...bindCommand('menu:'+space, space==='animation'?'Animação':'Ilustração', () => {
                  useLayoutStore.getState().select(space);setOpenMenu(null);
                })}>
                <span>{space==='animation'?'Animação':'Ilustração'}</span>{!activeLayout&&workspace===space&&<Check size={14}/>}
              </button>)}
              <div className="dropdown-sep" />
              {profiles.map(p=><button key={p.id} className="dropdown-item" role="menuitemradio"
                data-layout-id={p.id} aria-checked={activeLayout===p.id}
                title={p.name+' · '+(p.space==='illustration'?'Ilustração':'Animação')}
                onClick={()=>{useLayoutStore.getState().select(p.space,p.id);setOpenMenu(null)}}>
                <span>{p.name}</span>{activeLayout===p.id&&<Check size={14}/>}
              </button>)}
              <button className="dropdown-item" role="menuitem" data-layout-create onClick={()=>editLayout('create')}>
                <span>Criar novo layout…</span><span aria-hidden="true">+</span>
              </button>
              {activeLayout&&<>
                <button className="dropdown-item" role="menuitem" onClick={()=>editLayout('rename')}>Renomear layout…</button>
                <button className="dropdown-item" role="menuitem" onClick={()=>editLayout('delete')}>Excluir layout…</button>
              </>}
              {saveError&&<div className="layout-error" role="alert">Não foi possível salvar a disposição dos painéis.</div>}
              <div className="dropdown-sep" />
              {!activeLayout&&<button role="menuitem" className="dropdown-item" {...bindCommand('menu:resetLayout', 'Restaurar layout', ()=>{useLayoutStore.getState().reset(workspace);setOpenMenu(null)})}>Restaurar layout</button>}
            </TitleMenu>
          </div>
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
      {!toolbar&&!openMenu&&<div className="action-reveal no-drag">
        <button onClick={toggleToolbar}><PanelTop size={14}/>Exibir barra de ações</button>
      </div>}
      {toolbar && <div className="top-toolbar action-strip" role="group" aria-label="Ações da área de trabalho">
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
                title="Referências da cena"
              >
                <span>Referências</span>
              </button>

              <button
                className={`icon-btn ${notesPanelOpen ? 'active' : ''}`}
                onClick={toggleNotesPanel}
                aria-pressed={notesPanelOpen}
                data-notes-btn="true"
                style={{ gap: 4 }}
                title="Notas (Alt+N)"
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
            className={`icon-btn ${postVisible ? 'active' : ''}`}
            onClick={() => showPost(!postVisible)}
            data-effect="true"
            title="Pós-Produção ativa — clique para ajustar"
          >
            <Sparkles size={12} />
            <span>Pós-produção</span>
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
          <span>{timelapseBusy ? 'MP4 ' + recProgress + '%' : timelapseRecording ? '● REC' : '○ REC'}</span>
          {timelapseCount > 0 && (
            <span className="action-count">
              {timelapseCount}
            </span>
          )}
          <ChevronDown size={11} style={{ opacity: 0.75 }} />
        </button>
      </div>}

      {editingLayout&&<LayoutDialog operation={editingLayout} close={()=>setEditingLayout(undefined)}/>}
      {showRecents && <RecentProjectsDialog paths={recentProjects} onOpen={handleOpenRecent} onClose={() => setShowRecents(false)} />}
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
