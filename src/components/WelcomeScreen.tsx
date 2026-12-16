import './WelcomeScreen.css';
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
  FileImage,
  Flame,
  Play,
  Film,
  Search
} from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { openEditorProject } from './openEditorProject';
import { useWelcomeRecents } from './useWelcomeRecents';
import { useRecentDrag } from './useRecentDrag';

function formatProjectTitle(fp: string): string {
  const base = fp.split(/[\\/]/).pop() || fp;
  return base.replace(/\.(celsketch|nexo|hrm)$/i, '');
}

function formatParentFolder(fp: string): string {
  const parts = fp.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 1) return '';
  return parts[parts.length - 2] || '';
}

interface LibraryHost {
  openFile:(path:string)=>void;
  pickFile:()=>void;
  create:(action:'new'|'warmup')=>void;
  busy:boolean;
  controls:React.ReactNode;
  status:React.ReactNode;
  news:React.ReactNode;
  activity?:React.ReactNode;
  showNews:boolean;
}
export const WelcomeScreen: React.FC<{host?:LibraryHost}> = ({host}) => {
  const [search,setSearch] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const launchNew = () => { if (!host) setNewProjectModalOpen(true); else if (!host.busy) host.create('new'); };
  const { createWarmupScene, loadProjectData, setShowWelcome, setNewProjectModalOpen } = useHarmonyStore();
  const {
    recentProjects, recentThumbs, recentAnimData, hoveredPath, setHoveredPath,
    loadingHoverPath, hoverFrameIdx, handleRemoveRecent, handleClearRecents,
    rememberRecent, moveRecent
  } = useWelcomeRecents();
  const { draggingIdx, dragOverIdx, cardRefs, didDragRef, startRecentDrag } = useRecentDrag(moveRecent);
  const library = useClientFolders(recentProjects, search);
  const searching = search.trim().length > 0;
  const filtered = searching || library.recentOnly || !library.sortable;
  const clearFilters = () => {
    setSearch('');
    // The folder selector owns its filter state. Reuse its normal change handler.
    const folder = searchInput.current?.closest('main')?.querySelector<HTMLSelectElement>('.client-bar select');
    if (folder && folder.value !== 'all') {
      folder.value = 'all';
      folder.dispatchEvent(new Event('change', { bubbles: true }));
    }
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
  }, [host,setNewProjectModalOpen]);

  return (
    <div data-welcome-screen="true" data-launcher-shell={host ? "true" : undefined} className="studio-home project-library">
      <div className="title-bar drag-region">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img
            src="./icon.png"
            alt="CelSketch"
            style={{ width: 17, height: 17, borderRadius: 4, objectFit: 'contain' }}
          />
          <span style={{ fontWeight: 600, color: '#e5e7eb', fontSize: 12 }}>CelSketch</span>
        </div>
        <div style={{ display: 'flex' }} className="no-drag">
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
        <aside data-welcome-sidebar="true" className="studio-sidebar">
          <div className="studio-brand"><img src="./icon.png" alt="" />CelSketch</div>
          <div className="studio-actions">
            <SidebarHighlight/>
            <button data-welcome-new="true" data-launcher-open-btn={host ? "true" : undefined} disabled={host?.busy} onClick={launchNew}>
              <FilePlus size={16} />Novo projeto<kbd>Ctrl+N</kbd>
            </button>
            <button data-welcome-open="true" disabled={host?.busy} onClick={handleOpenExisting}>
              <FolderOpen size={16} />Abrir projeto<kbd>Ctrl+O</kbd>
            </button>
            <button data-welcome-warmup="true" disabled={host?.busy} onClick={() => host ? host.create("warmup") : createWarmupScene()}>
              <Flame size={16} />Aquecimento
            </button>
          </div>
          {host?.controls}
          <div className="studio-utilities">
            <SidebarHighlight/>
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
          </div>
        </aside>
        <main className="studio-gallery">
          {host?.activity ? host.activity : host?.showNews ? host.news : <>
          <header><h1>Biblioteca</h1>
            <label className="library-search">
              <Search size={15} aria-hidden="true" />
              <input ref={searchInput} type="search" aria-label="Buscar projetos" placeholder="Buscar projeto ou pasta" value={search} onChange={e => setSearch(e.target.value)} />
            </label>
            {library.recentOnly && recentProjects.length > 0 && <button onClick={handleClearRecents}>Limpar recentes</button>}
          </header>
          {library.toolbar}
          {library.paths.length === 0 && (
            <div className="studio-empty library-empty">
              <div role="status">
                <h2>{searching ? 'Nenhum projeto encontrado' : library.recentOnly ? 'Nenhum projeto recente' :
                  filtered ? 'Nenhum projeto neste filtro' : 'Sua biblioteca está vazia'}</h2>
                <p>{searching ? 'Tente outro nome ou limpe os filtros.' :
                  filtered ? 'Limpe os filtros para ver todos os projetos.' : 'Crie um projeto ou abra um arquivo do computador.'}</p>
              </div>
              <div className="library-empty-actions">
                {filtered && <button onClick={clearFilters}>Limpar filtros</button>}
                {!searching && <>
                  <button className="library-create" disabled={host?.busy} onClick={launchNew}>
                    <FilePlus size={16} aria-hidden />Novo projeto
                  </button>
                  <button disabled={host?.busy} onClick={handleOpenExisting}>
                    <FolderOpen size={16} aria-hidden />Abrir projeto
                  </button>
                </>}
              </div>
            </div>
          )}
          <div className="studio-scroll"><div className="studio-grid">
                  {library.paths.map((fp, idx) => {
                    const draggable = library.sortable && recentProjects[idx] === fp;
                    const title = formatProjectTitle(fp);
                    const folder = formatParentFolder(fp);
                    const animInfo = recentAnimData[fp];
                    const isHovered = hoveredPath === fp;
                    const isAnimated = Boolean(animInfo && animInfo.frames.length > 1);
                    const activeSrc =
                      isHovered && isAnimated && animInfo
                        ? animInfo.frames[hoverFrameIdx % animInfo.frames.length]
                        : recentThumbs[fp];
                    const isBeingDragged = draggingIdx === idx;
                    const isDropTarget = draggingIdx !== null && dragOverIdx === idx && draggingIdx !== idx;

                    return (
                      <div
                        key={fp}
                        ref={(el) => {
                          if (el && draggable) cardRefs.current.set(idx, el);
                          else cardRefs.current.delete(idx);
                        }}
                        onPointerDown={draggable ? (e) => startRecentDrag(idx, e) : undefined}
                        onClick={() => handleOpenRecent(fp)}
                        onMouseEnter={() => setHoveredPath(fp)}
                        onMouseLeave={() => setHoveredPath(null)}
                        title={fp + (draggable ? '\nClique para abrir • Arraste para reorganizar' : '\nClique para abrir')}
                        className="studio-card"
                        data-dragged={isBeingDragged}
                        data-target={isDropTarget}
                      >
                        <button className="studio-card-open" disabled={host?.busy} aria-label={`Abrir ${title}`} onClick={e => {
                          e.stopPropagation();
                          handleOpenRecent(fp);
                        }} />
                        <div className="studio-preview">
                          {activeSrc ? (
                            <img
                              src={activeSrc}
                              alt={title}
                              draggable={false}
                            />
                          ) : (
                            <FileImage size={34} strokeWidth={1.3} color="#5a6478" />
                          )}

                          <button className="studio-remove" onPointerDown={e => e.stopPropagation()}
                            onClick={e => {
                              e.stopPropagation();
                              if (library.recentOnly || library.forget(fp)) handleRemoveRecent(e, fp);
                            }} title={library.recentOnly ? 'Remover dos recentes' : 'Remover da Biblioteca sem apagar o arquivo'}>
                            <X size={13} />
                          </button>
                          {/* Animated FPS Badge or Subtle Loading Indicator */}
                          {isAnimated && animInfo ? (
                            <span
                              style={{
                                position: 'absolute',
                                left: 7,
                                bottom: 7,
                                background: isHovered ? 'rgba(37, 99, 235, 0.92)' : 'rgba(15, 23, 42, 0.82)',
                                color: isHovered ? '#ffffff' : '#93c5fd',
                                fontSize: 9.5,
                                fontWeight: 700,
                                padding: '2px 6px',
                                borderRadius: 4,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                pointerEvents: 'none'
                              }}
                            >
                              <Play size={8} fill="currentColor" />
                              {animInfo.fps} FPS
                            </span>
                          ) : isHovered && loadingHoverPath === fp ? (
                            <span
                              style={{
                                position: 'absolute',
                                left: 7,
                                bottom: 7,
                                background: 'rgba(15, 23, 42, 0.85)',
                                color: '#cbd5e1',
                                fontSize: 9.5,
                                fontWeight: 600,
                                padding: '2px 7px',
                                borderRadius: 4,
                                pointerEvents: 'none'
                              }}
                            >
                              Carregando...
                            </span>
                          ) : null}
                        </div>

                        {library.picker(fp,title)}
                        <div className="studio-caption">
                          <Film size={16} aria-hidden="true" />
                          <div><strong>{title}</strong>{folder && <small>{folder}</small>}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

          </>}
          {host?.status}
        </main>
      </div>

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
