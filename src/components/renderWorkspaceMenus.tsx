import { addPostLayer } from '../store/postLayers';
import { TitleMenu } from './TitleMenu';
import { useHarmonyStore } from '../store/useHarmonyStore';
import type { useTitleBarStatus } from './useTitleBarStatus';
import type { TitleMenuBindings } from './titleMenuBindings';
import { names, panels, useLayoutStore } from '../store/panelLayout';
import { formatShortcutLabel } from '../utils/shortcuts';

type Layout = ReturnType<typeof useLayoutStore.getState>;
type Workspace = Layout['profiles'][number]['space'];
type WorkspaceStatus = Pick<ReturnType<typeof useTitleBarStatus>,
  'infiniteCanvas' | 'showGrid' | 'perspectiveMode' | 'symmetryMode' | 'showCameraFrame' |
  'showSafeArea' | 'cameraViewMode' | 'hasCameraLayer' | 'postProcessActive' | 'lightTable' |
  'onionSkin' | 'autoSaveEnabled' | 'autoSaveIntervalSec' | 'referenceWindowOpen' | 'notesPanelOpen'>;

export function renderWorkspaceMenus(
  { openMenu, setOpenMenu, bindCommand }: TitleMenuBindings,
  status: WorkspaceStatus,
  workspace: Workspace,
  hidden: Layout[Workspace]['hidden'],
  shortcuts: ReturnType<typeof useHarmonyStore.getState>['customShortcuts'],
  hasStudy: boolean,
  onOpenWheel: () => void, openEditable?: () => void
) {
  const {
    infiniteCanvas, showGrid, perspectiveMode, symmetryMode, showCameraFrame, showSafeArea,
    cameraViewMode, hasCameraLayer, postProcessActive, lightTable, onionSkin,
    autoSaveEnabled, autoSaveIntervalSec, referenceWindowOpen, notesPanelOpen
  } = status;
  const {
    resetView,
    setSettingsModalOpen,
    setAutoSaveEnabled,
    toggleReferenceWindow,
    toggleNotesPanel,
    toggleSymmetry,
    setPerspectiveMode,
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
    setNewProjectModalOpen,
    duplicateFrameToNext,
    addLayer,
    togglePlay
  } = useHarmonyStore.getState();
  const showPost = (visible:boolean)=>useLayoutStore.getState().reveal(workspace,'post',!visible);

  return (
    <>
      {/* View Menu */}
      <TitleMenu name="view" label="Exibir" openMenu={openMenu} setOpenMenu={setOpenMenu} width={254}>
        <TitleMenu label="Painéis">

          <button role="menuitem" className="dropdown-item" {...bindCommand('menu:monitor', 'Monitor de desempenho', () => {
            setOpenMenu(null); window.dispatchEvent(new Event('celsketch:monitor'));
          }, false, 'toggle_monitor')}>
            <span>Monitor de desempenho</span><span>{formatShortcutLabel(shortcuts.toggle_monitor)}</span>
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
          <button role="menuitemcheckbox" aria-checked={symmetryMode === 'vertical'} className="dropdown-item" {...bindCommand('menu:symmetry', 'Simetria', () => { toggleSymmetry(); setOpenMenu(null); })}>
            <span>Simetria</span><span>{symmetryMode === 'vertical' ? '✓' : ''}</span>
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
          <button role="menuitemcheckbox" className="dropdown-item"
            aria-checked={hasCameraLayer && cameraViewMode} disabled={!hasCameraLayer}
            {...bindCommand('menu:cameraView', 'Visão da câmera', () => {
              toggleCameraViewMode();
              setOpenMenu(null);
            }, !hasCameraLayer)}>
            <span>Visão da câmera</span><span>{hasCameraLayer && cameraViewMode ? '✓' : ''}</span>
          </button>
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
            <span>Referências</span><span>{formatShortcutLabel(shortcuts.toggle_ref)}</span>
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
      <TitleMenu name="insert" label="Inserir" openMenu={openMenu} setOpenMenu={setOpenMenu} width={238}>
        <TitleMenu label="Pincéis e formas" width={235}>
        {([['tips','Pincéis personalizados'],['shapes','Construtor de formas']] as const).map(([mode,label])=>
          <button key={mode} role="menuitem" className="dropdown-item" {...bindCommand('menu:'+mode,label,()=>{
            setOpenMenu(null);window.dispatchEvent(new CustomEvent('celsketch:art-tool',{detail:mode}));
          })}>{label}</button>)}
        </TitleMenu>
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

      {/* Ajustes */}
      <TitleMenu name="filters" label="Ajustes" openMenu={openMenu} setOpenMenu={setOpenMenu} width={260}>
        <TitleMenu label="Cor e luz">
          <button role="menuitem" className="dropdown-item" {...bindCommand('menu:hsv', 'Matiz e saturação…', () => { setHsvModalOpen(true); setOpenMenu(null); })}>
            <span>Matiz e saturação…</span><span className="filter-shortcut">Ctrl+U</span>
          </button>
          <button role="menuitem" className="dropdown-item" {...bindCommand('menu:contrast', 'Contraste…', () => { setLevelsModalOpen(true, 'contrast'); setOpenMenu(null); })}>
            <span>Contraste…</span>
          </button>
          <button role="menuitem" className="dropdown-item" {...bindCommand('menu:levels', 'Níveis…', () => { setLevelsModalOpen(true); setOpenMenu(null); })}>
            <span>Níveis…</span><span className="filter-shortcut">Ctrl+L</span>
          </button>
        </TitleMenu>
        <TitleMenu label="Efeitos" width={265}>
          <button role="menuitem" className="dropdown-item" disabled={!openEditable}
            title={openEditable ? 'Desfoque, brilho, sombra e curva tonal' : 'Selecione uma camada de desenho desbloqueada'}
            onClick={() => { setOpenMenu(null); openEditable?.(); }}>
            Efeitos da camada…
          </button>
          <button role="menuitem" className="dropdown-item" {...bindCommand('menu:blur', 'Desfoque…', () => { setBlurModalOpen(true); setOpenMenu(null); })}>
            <span>Desfoque…</span><span className="filter-shortcut">Ctrl+Shift+B</span>
          </button>

          <button role="menuitem" className="dropdown-item" {...bindCommand('menu:post', 'Pós-produção', () => { addPostLayer(); showPost(true); setOpenMenu(null); })}>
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
    </>
  );
}
