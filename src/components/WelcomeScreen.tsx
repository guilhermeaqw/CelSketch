import { SidebarHighlight } from './SidebarHighlight';
import { useClientFolders } from './ClientFolders';
import React, { useState, useEffect, useRef, useCallback } from 'react';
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
import { unpackProjectPayload } from '../utils/projectCodec';
import { decodeAudioBufferTrack } from '../utils/appUtils';
import {
  buildProjectPreviewFrames,
  clearAllCachedPreviews,
  deleteCachedPreview,
  getCachedPreview,
  saveCachedPreview,
  type CachedAnimPreview
} from '../utils/previewCache';

const RECENT_KEY = 'celsketch_recent_projects';
const THUMBS_KEY = 'celsketch_recent_thumbs';

function loadRecentThumbs(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(THUMBS_KEY) || '{}');
  } catch {
    return {};
  }
}

function loadRecentPaths(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveRecentPath(filePath: string): string[] {
  const existing = loadRecentPaths().filter((p) => p !== filePath);
  const updated = [filePath, ...existing].slice(0, 12);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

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
  interact:()=>void;
  controls:React.ReactNode;
  status:React.ReactNode;
  news:React.ReactNode;
  activity?:React.ReactNode;
  showNews:boolean;
}
export const WelcomeScreen: React.FC<{host?:LibraryHost}> = ({host}) => {
  const [search,setSearch] = useState('');
  const launchNew = () => { if (!host) setNewProjectModalOpen(true); else if (!host.busy) host.create('new'); };
  const { createWarmupScene, loadProjectData, setShowWelcome, setNewProjectModalOpen } = useHarmonyStore();
  const [recentProjects, setRecentProjects] = useState<string[]>(() => loadRecentPaths());
  const library = useClientFolders(recentProjects, search);
  const featured = library.sortable && recentProjects.length > 0;
  useEffect(() => {
    const refresh = (e: StorageEvent) => {
      if (e.key === RECENT_KEY || e.key === null) setRecentProjects(loadRecentPaths());
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  const [recentThumbs, setRecentThumbs] = useState<Record<string, string>>(() => loadRecentThumbs());
  const [recentAnimData, setRecentAnimData] = useState<Record<string, CachedAnimPreview>>({});
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [loadingHoverPath, setLoadingHoverPath] = useState<string | null>(null);
  const [hoverFrameIdx, setHoverFrameIdx] = useState(0);

  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const cardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const didDragRef = useRef(false);
  const inflightRef = useRef<Set<string>>(new Set());
  const loadedFullRef = useRef<Set<string>>(new Set());

  // Shared preview builder: reads from disk once, streams early frames, persists to IndexedDB for 0ms next time!
  const loadPreviewForPath = useCallback(async (fp: string, isCancelled?: () => boolean) => {
    if (!window.harmonyAPI || inflightRef.current.has(fp) || loadedFullRef.current.has(fp)) return;
    inflightRef.current.add(fp);
    try {
      const res = await window.harmonyAPI.openProjectByPath(fp);
      if (isCancelled?.() || res.canceled || (!res.content && !res.bytes)) return;
      const parsed = await unpackProjectPayload(res);
      if (isCancelled?.() || !parsed.layers || !parsed.width || !parsed.height) return;

      const finalPreview = await buildProjectPreviewFrames(parsed, {
        isCancelled,
        onPartial: (partial) => {
          if (isCancelled?.()) return;
          setRecentAnimData((prev) => ({ ...prev, [fp]: partial }));
          if (partial.poster) {
            setRecentThumbs((prev) => (prev[fp] ? prev : { ...prev, [fp]: partial.poster }));
          }
        }
      });

      if (isCancelled?.() || !finalPreview || finalPreview.frames.length === 0) return;
      loadedFullRef.current.add(fp);
      setRecentAnimData((prev) => ({ ...prev, [fp]: finalPreview }));
      saveCachedPreview(fp, finalPreview).catch(() => {});

      const thumbs = loadRecentThumbs();
      thumbs[fp] = finalPreview.poster;
      try {
        localStorage.setItem(THUMBS_KEY, JSON.stringify(thumbs));
      } catch {
        // ignore storage quota
      }
      setRecentThumbs(prev => ({ ...prev, [fp]: finalPreview.poster }));
    } catch {
      // skip unreadable files
    } finally {
      inflightRef.current.delete(fp);
    }
  }, []);

  // 1) Instant hydration from IndexedDB cache on mount + gentle background idle pre-warming for uncached recents!
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (recentProjects.length === 0) return;

      // Fast IndexedDB hit (~2ms) so hover plays INSTANTLY with zero wait!
      const cachedEntries: Record<string, CachedAnimPreview> = {};
      const thumbUpdates: Record<string, string> = {};
      const missing: string[] = [];

      await Promise.all(
        recentProjects.map(async (fp) => {
          const hit = await getCachedPreview(fp);
          if (hit && hit.frames.length > 0) {
            cachedEntries[fp] = hit;
            loadedFullRef.current.add(fp);
            thumbUpdates[fp] = hit.poster;
          } else {
            missing.push(fp);
          }
        })
      );

      if (cancelled) return;
      if (Object.keys(cachedEntries).length > 0) {
        setRecentAnimData((prev) => ({ ...cachedEntries, ...prev }));
        setRecentThumbs((prev) => ({ ...prev, ...thumbUpdates }));
      }

      // Gently pre-warm top 6 uncached cards in background so hovering any of them is instant!
      if (!window.harmonyAPI || missing.length === 0) return;
      for (const fp of missing.slice(0, 6)) {
        if (cancelled) return;
        await new Promise((r) => setTimeout(r, 80));
        if (cancelled) return;
        await loadPreviewForPath(fp, () => cancelled);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [recentProjects, loadPreviewForPath]);

  // 2) Priority hover load if user hovers an uncached card before background pre-warm reaches it
  useEffect(() => {
    if (!hoveredPath) {
      setLoadingHoverPath(null);
      return;
    }
    if (loadedFullRef.current.has(hoveredPath)) {
      setLoadingHoverPath(null);
      return;
    }
    let cancelled = false;
    const fp = hoveredPath;
    setLoadingHoverPath(fp);
    loadPreviewForPath(fp, () => cancelled).finally(() => {
      if (!cancelled) setLoadingHoverPath((curr) => (curr === fp ? null : curr));
    });
    return () => {
      cancelled = true;
    };
  }, [hoveredPath, loadPreviewForPath]);

  // 3) Real-FPS hover playback matching each project's exact FPS!
  useEffect(() => {
    if (!hoveredPath) return;
    const data = recentAnimData[hoveredPath];
    if (!data || data.frames.length <= 1) return;
    setHoverFrameIdx(0);
    const intervalMs = Math.max(24, Math.round((1000 / Math.max(1, data.fps)) * data.step));
    const id = window.setInterval(() => {
      setHoverFrameIdx((prev) => (prev + 1) % data.frames.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [hoveredPath, recentAnimData]);

  const handleRemoveRecent = (e: React.MouseEvent, fp: string) => {
    e.stopPropagation();
    const updated = recentProjects.filter((p) => p !== fp);
    setRecentProjects(updated);
    loadedFullRef.current.delete(fp);
    deleteCachedPreview(fp).catch(() => {});
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
      const thumbs = loadRecentThumbs();
      delete thumbs[fp];
      localStorage.setItem(THUMBS_KEY, JSON.stringify(thumbs));
      setRecentThumbs(thumbs);
    } catch {
      // ignore
    }
  };

  const startRecentDrag = (idx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    let currentOver = idx;

    const onMove = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        active = true;
        didDragRef.current = true;
        setDraggingIdx(idx);
        setDragOverIdx(idx);
      }
      if (!active) return;

      for (const [i, el] of cardRefs.current.entries()) {
        const r = el.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
          currentOver = i;
          setDragOverIdx(i);
          break;
        }
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (active && currentOver !== idx) {
        setRecentProjects((prev) => {
          const next = [...prev];
          const [moved] = next.splice(idx, 1);
          next.splice(currentOver, 0, moved);
          try {
            localStorage.setItem(RECENT_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
      }
      setDraggingIdx(null);
      setDragOverIdx(null);
      if (active) {
        window.setTimeout(() => {
          didDragRef.current = false;
        }, 60);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const restoreAudioIfSaved = async (sceneId: string, wasAlreadyOpen: boolean, audioTrackPath?: string | null) => {
    if (wasAlreadyOpen || !audioTrackPath || !window.harmonyAPI?.readAudioByPath) return;
    const audioRes = await window.harmonyAPI.readAudioByPath(audioTrackPath);
    if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
      const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
      if (track) {
        useHarmonyStore.getState().attachLoadedAudio(sceneId, track);
      }
    }
  };

  const handleOpenExisting = async () => {
    if(host){if(!host.busy)host.pickFile();return;}
    if (!window.harmonyAPI) return;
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
        setShowWelcome(false);
        await restoreAudioIfSaved(loaded.sceneId, loaded.wasAlreadyOpen, parsed.audioTrackPath);
      } catch (err) {
        console.error('Failed to open project', err);
        window.alert('Arquivo de projeto inválido ou corrompido.');
      }
    }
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
    if (!res.canceled && (res.content || res.bytes)) {
      try {
        const parsed = await unpackProjectPayload(res);
        const loaded = loadProjectData(parsed, filePath);
        setShowWelcome(false);
        await restoreAudioIfSaved(loaded.sceneId, loaded.wasAlreadyOpen, parsed.audioTrackPath);
      } catch (err) {
        console.error('Failed to open recent project', err);
        window.alert('Arquivo de projeto inválido ou corrompido.');
      }
    }
  };

  const handleClearRecents = () => {
    localStorage.removeItem(RECENT_KEY);
    localStorage.removeItem(THUMBS_KEY);
    loadedFullRef.current.clear();
    clearAllCachedPreviews().catch(() => {});
    setRecentProjects([]);
    setRecentThumbs({});
    setRecentAnimData({});
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowShortcutsModal(false);
        return;
      }
      if (useHarmonyStore.getState().newProjectModalOpen) return;
      if (document.querySelector('[role="dialog"]')) return;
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
    <div data-welcome-screen="true" data-launcher-shell={host ? "true" : undefined} className="studio-home project-library" onPointerDownCapture={host?.interact} onKeyDownCapture={host?.interact}>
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
            <button onClick={() => setShowShortcutsModal(true)}><Keyboard size={15} />Atalhos do teclado</button>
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
              <input type="search" aria-label="Buscar projetos" placeholder="Buscar projeto ou cliente" value={search} onChange={e => setSearch(e.target.value)} />
            </label>
            {library.recentOnly && recentProjects.length > 0 && <button onClick={handleClearRecents}>Limpar recentes</button>}
          </header>
          {library.toolbar}
          {library.paths.length === 0 && (
            <div className="studio-empty">
              <h2>{search ? 'Nenhum projeto encontrado' : library.recentOnly ? 'Nenhum projeto recente' : 'Nenhum projeto aqui'}</h2>
              <p>{search ? 'Tente outro nome ou selecione Todos os projetos.' : 'Abra um projeto ou use o seletor de pasta em Todos os projetos.'}</p>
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

                    return (<React.Fragment key={fp}>
                      {idx===1 && featured && <h2 className="library-shelf-title">Outros projetos</h2>}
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
                        className={"studio-card"+(idx===0 && featured?" library-feature":"")}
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
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'contain',
                                background: '#1a1b22'
                              }}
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
                          <div>{idx===0 && featured && <small>Projeto em destaque</small>}<strong>{title}</strong>{folder && <small>{folder}</small>}</div>
                        </div>
                      </div>
                    </React.Fragment>);
                  })}
                </div>
              </div>

          </>}
          {host?.status}
        </main>
      </div>

      {/* Clean Shortcuts Modal (Opened on Demand from Left Sidebar) */}
      {showShortcutsModal && (
        <div
          onClick={() => setShowShortcutsModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.62)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 410,
              background: '#222630',
              border: '1px solid #3c4355',
              borderRadius: 8,
              overflow: 'hidden',
              boxShadow: '0 14px 38px rgba(0,0,0,0.68)'
            }}
          >
            <div
              style={{
                height: 36,
                background: '#1a1d25',
                borderBottom: '1px solid #2f3545',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 12px',
                fontWeight: 600,
                fontSize: 12.5
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Keyboard size={14} color="#60a5fa" />
                Atalhos Essenciais
              </span>
              <button className="icon-btn" onClick={() => setShowShortcutsModal(false)}>
                <X size={14} />
              </button>
            </div>
            <div
              style={{
                padding: 14,
                display: 'grid',
                gridTemplateColumns: '1fr',
                gap: 7,
                fontSize: 11.5,
                color: '#b4bfd2'
              }}
            >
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
                <div
                  key={keys}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    paddingBottom: 5,
                    borderBottom: '1px solid #2b303e'
                  }}
                >
                  <strong style={{ color: '#93c5fd', fontFamily: 'monospace', fontSize: 11, flexShrink: 0 }}>
                    {keys}
                  </strong>
                  <span style={{ textAlign: 'right' }}>{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
