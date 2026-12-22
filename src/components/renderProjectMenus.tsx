import { TitleMenu } from './TitleMenu';
import { useHarmonyStore } from '../store/useHarmonyStore';
import type { useTitleBarStatus } from './useTitleBarStatus';
import type { TitleMenuBindings } from './titleMenuBindings';
import { exportInfiniteView } from '../utils/exportInfiniteView';
import type { useTitleProjectFiles } from './useTitleProjectFiles';

type ProjectStatus = Pick<ReturnType<typeof useTitleBarStatus>, 'projectName' | 'infiniteCanvas' | 'canUndo' | 'canRedo'>;

export function renderProjectMenus(
  { openMenu, setOpenMenu, bindCommand }: TitleMenuBindings,
  { projectName, infiniteCanvas, canUndo, canRedo }: ProjectStatus,
  files: ReturnType<typeof useTitleProjectFiles>, openCopyright: () => void
) {
  const { recentProjects, setShowRecents, handleSave, handleOpen, handleOpenRecent,
    handleImportAudio, handleImportArtwork } = files;
  const { undo, redo, clearCurrentFrame, duplicateFrameToNext,
    setNewProjectModalOpen, setExportModalOpen } = useHarmonyStore.getState();
  const requestImage = (detail: 'open' | 'layer') => {
    setOpenMenu(null);
    window.dispatchEvent(new CustomEvent('celsketch:image', { detail }));
  };

  const handleNewScene = () => {
    setOpenMenu(null);
    setNewProjectModalOpen(true);
  };

  return (
    <>
      {/* File Menu */}
      <TitleMenu name="file" label="Arquivo" openMenu={openMenu} setOpenMenu={setOpenMenu}>
        <TitleMenu label="Projetos">
          <button role="menuitem" className="dropdown-item" {...bindCommand('menu:new', 'Novo projeto', handleNewScene)}>
            <span>Novo projeto</span><span style={{ color: '#888' }}>Ctrl+N</span>
          </button>
          <button role="menuitem" className="dropdown-item" onClick={() => {
            setOpenMenu(null);
            useHarmonyStore.getState().createWarmupScene();
          }}>
            <span>Aquecimento</span>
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
        <div className="dropdown-sep" />
        <TitleMenu label="Importar">
          <button role="menuitem" className="dropdown-item"
            {...bindCommand('menu:openImage', 'Abrir imagem…', () => requestImage('open'))}>
            <span>Abrir imagem…</span>
          </button>
          <button role="menuitem" className="dropdown-item"
            {...bindCommand('menu:insertImage', 'Inserir imagem como camada…', () => requestImage('layer'))}>
            <span>Inserir imagem como camada…</span>
          </button>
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
          <button role="menuitem" className="dropdown-item" {...bindCommand('menu:saveAs', 'Salvar como projeto, PNG, JPEG ou PSD…', () => handleSave('saveAs'))}>
            <span>Salvar como…</span><span style={{ color: '#888' }}>Ctrl+Shift+S</span>
          </button>
          <div className="dropdown-sep" />
          <button role="menuitem"
            className="dropdown-item"
            {...bindCommand('menu:export', 'Exportar animação…', () => {
              setOpenMenu(null);
              setExportModalOpen(true);
            })}
          >
            <span>Exportar animação…</span>
          </button>
          <button role="menuitem" className="dropdown-item"
            {...bindCommand('menu:copyright', 'Copyright · Marca-d’água…', () => {
              setOpenMenu(null);
              openCopyright();
            })}>
            <span>Copyright · Marca-d’água…</span>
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
    </>
  );
}
