import './WelcomeScreen.css';
import './LauncherRail.css';
import './CorteLibrary.css';
import './ThemeLibrary.css';
import { useDesignPreview } from '../designPreview';
import { DesignPicker } from './DesignPicker';
import { ProjectSpotlight } from './ProjectSpotlight';
import {Settings, CircleHelp, GalleryHorizontalEnd} from 'lucide-react';
import { projectDrop } from './projectImageDrop';
import type { LibraryAction } from '../../electron/libraryAction';
import { SidebarHighlight } from './SidebarHighlight';
import { useClientFolders } from './ClientFolders';
import React, { useState, useEffect, useRef } from 'react';
import {
  FilePlus,
  FolderOpen,
  Code2,
  Keyboard,
  Minus,
  Square,
  X,
  Flame,
  Search
} from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { openEditorProject } from './openEditorProject';
import { useWelcomeRecents } from './useWelcomeRecents';
import { useRecentDrag } from './useRecentDrag';
import { ProjectGrid } from './ProjectGrid';

interface LibraryHost {
  openFile:(path:string)=>void;
  pickFile:()=>void;
  create:(action:LibraryAction,folder?:{id:string;name:string})=>void;
  busy:boolean;
  controls:React.ReactNode;
  preferences?:React.ReactNode;
  status:React.ReactNode;
  news:React.ReactNode;
  activity?:React.ReactNode;
  showNews:boolean;
}
export const WelcomeScreen: React.FC<{host?:LibraryHost}> = ({host}) => {
  const design = useDesignPreview();
  const concept = host && design;
  const [search,setSearch] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const launchWarmup = () => host ? host.create('warmup') : createWarmupScene();
  const launchNew = () => { if (!host) setNewProjectModalOpen(true); else if (!host.busy) host.create('new',library.destination); };
  const { createWarmupScene, loadProjectData, setShowWelcome, setNewProjectModalOpen } = useHarmonyStore();
  const recents = useWelcomeRecents();
  const { recentProjects, handleClearRecents, rememberRecent, moveRecent } = recents;
  const drag = useRecentDrag(moveRecent);
  const { didDragRef } = drag;
  const library = useClientFolders(recentProjects, search);
  const searching = search.trim().length > 0;
  const [gallery,setGallery] = useState(false);
  const panorama = !!concept && library.allSelected && !searching && !host?.showNews;
  const canPresent = panorama && concept !== 'corte' && recentProjects.length > 0;
  useEffect(()=>{if(!canPresent)setGallery(false)},[canPresent]);
  const filtered = searching || library.recentOnly || !library.sortable;
  const clearFilters = () => {
    setSearch('');
    library.reset();
    searchInput.current?.focus();
  };
  const shortcuts = useRef<HTMLDialogElement>(null);

  const handleOpenExisting = async () => {
    if(host){if(!host.busy)host.pickFile();return;}
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.openProject();
    if (res.error) {
      window.alert(`Erro ao abrir projeto: ${res.error}`);
      return;
    }
    await openEditorProject(res, res.filePath || null, loadProjectData, () => {
      if (res.filePath) rememberRecent(res.filePath);
      setShowWelcome(false);
    }, 'Failed to open project');
  };

  const handleOpenRecent = async (filePath: string) => {
    if (didDragRef.current) return;
    if(host){if(!host.busy)host.openFile(filePath);return;}
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.openProjectByPath(filePath);
    if (res.error) {
      window.alert(`Não foi possível abrir este projeto:\n${res.error}`);
      return;
    }
    await openEditorProject(res, filePath, loadProjectData, () => {
      setShowWelcome(false);
    }, 'Failed to open recent project');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || useHarmonyStore.getState().newProjectModalOpen) return;
      if (document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]')) return;
      if (e.target instanceof HTMLSelectElement) return;
      if (e.key === 'Escape' && !document.querySelector(':popover-open')) setGallery(false);
      if (host && searchInput.current && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setGallery(false);
        searchInput.current.focus();
        searchInput.current.select();
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        launchNew();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleOpenExisting();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [host,setNewProjectModalOpen,library.destination?.id,library.destination?.name]);

  return (
    <div {...projectDrop(host?.create,undefined,host?.busy)} data-design={concept} data-welcome-screen="true" data-launcher-shell={host ? "true" : undefined} className="studio-home project-library">
      <div className="title-bar drag-region">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img
            src="./icon.png"
            alt="CelSketch"
            style={{ width: 17, height: 17, borderRadius: 4, objectFit: 'contain' }}
          />
          <span style={{ fontWeight: 600, color: '#e5e7eb', fontSize: 12 }}>CelSketch</span>
        </div>
        {host && <div className="launch-links no-drag">{host.controls}</div>}
        <div style={{ display: 'flex' }} className="no-drag">
          {host && <DesignPicker />}
          <button className="win-ctrl-btn" onClick={() => window.harmonyAPI?.minimize()} title="Minimizar">
            <Minus size={13} />
          </button>
          <button className="win-ctrl-btn" onClick={() => window.harmonyAPI?.maximize()} title="Maximizar">
            <Square size={11} />
          </button>
          <button className="win-ctrl-btn close" onClick={() => window.harmonyAPI?.close()} title="Fechar">
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="studio-layout">
        {host?.showNews ? null : <aside data-welcome-sidebar="true" className="studio-sidebar">
          {!host && <>
          <div className="studio-brand"><img src="./icon.png" alt="" />CelSketch</div>
          <div className="studio-actions">
            <SidebarHighlight/>
            <button data-welcome-new="true" onClick={launchNew}>
              <FilePlus size={16} />Novo projeto<kbd>Ctrl+N</kbd>
            </button>
            <button data-welcome-open="true" onClick={handleOpenExisting}>
              <FolderOpen size={16} />Abrir projeto<kbd>Ctrl+O</kbd>
            </button>
            {!host && <button data-welcome-warmup="true" onClick={launchWarmup}>
              <Flame size={16} />Aquecimento
            </button>}
          </div>

          </>}
          {!host?.showNews && library.sidebar}
          <div className="studio-utilities">
            {host && <>
            <button data-welcome-warmup="true" disabled={host?.busy} onClick={launchWarmup}>
              <Flame size={16} />Aquecimento
            </button>
              <details><summary><Settings size={15}/>Configurações</summary>{host.preferences}</details>
            </>}
            <details open={!host || undefined}>
              <summary hidden={!host}><CircleHelp size={15}/>Ajuda</summary>
            <button aria-haspopup="dialog" onClick={e => {
              // Native close restores the element focused before showModal, even on pointer activation.
              e.currentTarget.focus({ preventScroll: true });
              shortcuts.current?.showModal();
            }}><Keyboard size={15} />Atalhos do teclado</button>
            <button onClick={() => window.harmonyAPI?.openExternal
              ? window.harmonyAPI.openExternal('https://github.com/guilhermeaqw/CelSketch')
              : window.harmonyAPI?.openPath('https://github.com/guilhermeaqw/CelSketch')}>
              <Code2 size={15} />GitHub
            </button>
            </details>
          </div>
        </aside>}
        <main className="studio-gallery" data-panorama={panorama || undefined}>
          {host?.showNews ? host.news : <>
          {gallery && canPresent &&
            <ProjectSpotlight close={()=>setGallery(false)} design={concept} paths={recentProjects} covers={recents.recentThumbs} ensureCover={recents.ensureCover}
              open={handleOpenRecent} busy={host?.busy} />}
          <header><div className="folder-title">{library.parentLink}<h1 title={library.title}>{panorama ? 'Projetos' : host && library.allSelected ? 'Todos os projetos' : library.title}</h1>{canPresent && !gallery && <button className="present-library" title="Galeria de recentes" aria-label="Galeria de recentes"
            onClick={()=>{setGallery(true)}}><GalleryHorizontalEnd size={17}/><span>Galeria</span></button>}{library.actions}</div>
            <label className="library-search">
              <Search size={15} aria-hidden="true" />
              <input ref={searchInput} type="search" title={host ? "Buscar projetos (Ctrl+F)" : undefined} aria-keyshortcuts={host ? "Control+F Meta+F" : undefined} aria-label="Buscar projetos" placeholder={library.destination?(concept?"Buscar na pasta":"Buscar nesta pasta"):"Buscar projetos"} value={search} onChange={e => setSearch(e.target.value)} />
            </label>
            {host && <div className="project-commands">
              <button data-welcome-open="true" disabled={host.busy} onClick={handleOpenExisting} title="Abrir projeto (Ctrl+O)" aria-label="Abrir projeto"><FolderOpen size={17}/><span>Abrir</span></button>
              <button data-welcome-new="true" data-launcher-open-btn="true" disabled={host.busy} onClick={launchNew} title="Novo projeto (Ctrl+N)"><FilePlus size={16}/>Novo projeto</button>
            </div>}
            {library.recentOnly && recentProjects.length > 0 && <button onClick={handleClearRecents}>Limpar recentes</button>}
          </header>

          {library.toolbar}
          {library.subfolders}
          {!library.subfolders && library.paths.length === 0 && (
            <div className="studio-empty library-empty">
              <div role="status">
                <h2>{searching ? 'Nenhum projeto encontrado' : library.recentOnly ? 'Nenhum projeto recente' :
                  library.actions ? 'Pasta vazia' : filtered ? 'Nenhum projeto neste filtro' : 'Sua biblioteca está vazia'}</h2>
                <p>{searching ? 'Tente outro nome ou limpe os filtros.' :
                  library.actions ? 'Crie projetos aqui ou arraste um arquivo da biblioteca para esta pasta.' : filtered ? 'Limpe os filtros para ver todos os projetos.' : 'Crie um projeto ou abra um arquivo do computador.'}</p>
              </div>
              <div className="library-empty-actions">
                {filtered && <button onClick={clearFilters}>Limpar filtros</button>}
                {!searching && <>
                  <button className="library-create" disabled={host?.busy} onClick={launchNew}>
                    <FilePlus size={16} aria-hidden />Novo projeto
                  </button>
                  <button disabled={host?.busy} onClick={launchWarmup}>
                    <Flame size={16} aria-hidden />Aquecimento
                  </button>
                  <button disabled={host?.busy} onClick={handleOpenExisting}>
                    <FolderOpen size={16} aria-hidden />Abrir projeto
                  </button>
                </>}
              </div>
            </div>
          )}
          <ProjectGrid
            featured={panorama && !gallery ? Math.min(5,recentProjects.length) : 0}
            library={library}
            recents={recents}
            drag={drag}
            busy={host?.busy}
            handleOpenRecent={handleOpenRecent}
          />

          </>}
          {host?.showNews && host.status}
        </main>
      </div>

      {host && !host.showNews && <div className="library-dock">{host.activity}{host.status}</div>}

      <dialog ref={shortcuts} className="library-shortcuts" aria-labelledby="library-shortcuts-title"
        onClick={e => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        onKeyDown={e => {
          e.stopPropagation();
          if ((e.ctrlKey || e.metaKey) && ['n', 'o'].includes(e.key.toLowerCase())) e.preventDefault();
          // Keep both tab directions inside the two controls, including in a browser window.
          if (e.key === 'Tab') {
            e.preventDefault();
            const [close, list] = e.currentTarget.querySelectorAll<HTMLElement>('button, dl');
            (e.target === close ? list : close).focus();
          }
        }}>
        <header>
          <h2 id="library-shortcuts-title"><Keyboard size={15} aria-hidden />Atalhos Essenciais</h2>
          <button type="button" aria-label="Fechar atalhos" title="Fechar (Esc)"
            onClick={() => shortcuts.current?.close()}>
            <X size={16} aria-hidden />
          </button>
        </header>
        <dl tabIndex={0}>
          {[
            ['B / E / G / Shift+F', 'Pincel / Borracha / Balde / Preenchimento Inteligente'],
            ['[ / ]', 'Diminuir / Aumentar tamanho do pincel'],
            ['B / Q', 'Pincel / Borrar'],
            ['A / Shift+Q', 'Laço Livre / Laço Poligonal'],
            ['Ctrl+Alt+G', 'Clipping Mask (Recorte na camada abaixo)'],
            ['Ctrl+E', 'Mesclar camadas selecionadas'],
            ['Ctrl+T / C', 'Transformar / Cortar tela (Crop)'],
            ['F1 / Space / R', 'Espelhar / Mover tela / Rotacionar tela'],
            ['Shift+Space / ← →', 'Play-Pause / Frame anterior e próximo'],
            ['Alt+N', 'Abrir ou fechar Notas']
          ].map(([keys, desc]) => (
            <div key={keys}><dt>{keys}</dt><dd>{desc}</dd></div>
          ))}
        </dl>
      </dialog>
    </div>
  );
};
