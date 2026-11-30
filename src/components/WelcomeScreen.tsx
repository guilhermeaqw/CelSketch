import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  FilePlus,
  FolderOpen,
  Code2,
  Download,
  Keyboard,
  Minus,
  Square,
  X,
  FileImage,
  Flame,
  Play,
  Film,
  Smartphone,
  Sparkles
} from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { unpackProjectPayload } from '../utils/projectCodec';
import { decodeAudioBufferTrack } from '../App';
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

const PRESETS = [
  { label: 'Full HD 16:9', w: 1920, h: 1080 },
  { label: '4K UHD', w: 3840, h: 2160 },
  { label: 'Vertical 9:16', w: 1080, h: 1920 },
  { label: 'Quadrado 1:1', w: 1080, h: 1080 }
];

export const WelcomeScreen: React.FC = () => {
  const { createNewScene, createWarmupScene, loadProjectData, setShowWelcome } = useHarmonyStore();
  const [recentProjects, setRecentProjects] = useState<string[]>(() => loadRecentPaths());
  const [recentThumbs, setRecentThumbs] = useState<Record<string, string>>(() => loadRecentThumbs());
  const [recentAnimData, setRecentAnimData] = useState<Record<string, CachedAnimPreview>>({});
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [loadingHoverPath, setLoadingHoverPath] = useState<string | null>(null);
  const [hoverFrameIdx, setHoverFrameIdx] = useState(0);

  const [showNewModal, setShowNewModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [sceneName, setSceneName] = useState('Cena_01');
  const [width, setWidth] = useState(1920);
  const [height, setHeight] = useState(1080);
  const [fps, setFps] = useState(24);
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
          if (partial.frames[0]) {
            setRecentThumbs((prev) => (prev[fp] ? prev : { ...prev, [fp]: partial.frames[0] }));
          }
        }
      });

      if (isCancelled?.() || !finalPreview || finalPreview.frames.length === 0) return;
      loadedFullRef.current.add(fp);
      setRecentAnimData((prev) => ({ ...prev, [fp]: finalPreview }));
      saveCachedPreview(fp, finalPreview).catch(() => {});

      const thumbs = loadRecentThumbs();
      thumbs[fp] = finalPreview.frames[0];
      try {
        localStorage.setItem(THUMBS_KEY, JSON.stringify(thumbs));
      } catch {
        // ignore storage quota
      }
      setRecentThumbs({ ...thumbs });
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
            thumbUpdates[fp] = hit.frames[0];
          } else {
            missing.push(fp);
          }
        })
      );

      if (cancelled) return;
      if (Object.keys(cachedEntries).length > 0) {
        setRecentAnimData((prev) => ({ ...cachedEntries, ...prev }));
        setRecentThumbs((prev) => ({ ...thumbUpdates, ...prev }));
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
    if ((e.target as HTMLElement).closest('button')) return;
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

  const restoreAudioIfSaved = async (audioTrackPath?: string | null) => {
    if (!audioTrackPath || !window.harmonyAPI?.readAudioByPath) return;
    const audioRes = await window.harmonyAPI.readAudioByPath(audioTrackPath);
    if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
      const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
      if (track) {
        useHarmonyStore.getState().setAudioTrack(track);
        useHarmonyStore.setState({ isDirty: false });
      }
    }
  };

  const handleOpenExisting = async () => {
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.openProject();
    if (res.error) {
      window.alert(`Erro ao abrir projeto: ${res.error}`);
      return;
    }
    if (!res.canceled && (res.content || res.bytes)) {
      try {
        const parsed = await unpackProjectPayload(res);
        loadProjectData(parsed, res.filePath || null);
        if (res.filePath) setRecentProjects(saveRecentPath(res.filePath));
        setShowWelcome(false);
        await restoreAudioIfSaved(parsed.audioTrackPath);
      } catch (err) {
        console.error('Failed to open project', err);
        window.alert('Arquivo de projeto inválido ou corrompido.');
      }
    }
  };

  const handleOpenRecent = async (filePath: string) => {
    if (didDragRef.current) return;
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.openProjectByPath(filePath);
    if (res.error) {
      window.alert(`Não foi possível abrir este projeto:\n${res.error}`);
      return;
    }
    if (!res.canceled && (res.content || res.bytes)) {
      try {
        const parsed = await unpackProjectPayload(res);
        loadProjectData(parsed, filePath);
        setShowWelcome(false);
        await restoreAudioIfSaved(parsed.audioTrackPath);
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
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') {
        setShowNewModal(false);
        setShowShortcutsModal(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setShowNewModal(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleOpenExisting();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      data-welcome-screen="true"
      style={{
        width: '100vw',
        height: '100vh',
        background: '#1a1d24',
        color: '#e2e8f0',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      {/* Clean Top Window Bar (no duplicate hero buttons!) */}
      <div className="title-bar drag-region" style={{ background: '#14171d', borderBottom: '1px solid #242936' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img
            src="./icon.png"
            alt="CelSketch"
            style={{ width: 17, height: 17, borderRadius: 4, objectFit: 'cover' }}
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

      {/* Clean, Uncluttered 2-Column Studio Home */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {/* Left Sidebar: Brand + ALL Main Actions (Novo Projeto, Abrir, Aquecimento) + Utilities */}
        <aside
          data-welcome-sidebar="true"
          style={{
            width: 262,
            flexShrink: 0,
            background: '#171a21',
            borderRight: '1px solid #262b38',
            padding: '24px 18px 18px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 20
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            {/* Studio Brand */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 2px' }}>
              <img
                src="./icon.png"
                alt="CelSketch"
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  boxShadow: '0 6px 18px rgba(58, 134, 255, 0.25)'
                }}
              />
              <div>
                <div style={{ fontSize: 18, fontWeight: 700, color: '#ffffff', letterSpacing: '-0.2px', lineHeight: 1.15 }}>
                  CelSketch
                </div>
                <div style={{ fontSize: 11, color: '#7e889b', marginTop: 2 }}>
                  Animação 2D &amp; Desenho
                </div>
              </div>
            </div>

            {/* Primary Actions — One Single Clear Place (Zero Duplication!) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              <button
                data-welcome-new="true"
                onClick={() => setShowNewModal(true)}
                style={{
                  width: '100%',
                  background: 'linear-gradient(135deg, #2563eb, #3a86ff)',
                  border: '1px solid #60a5fa',
                  color: '#fff',
                  padding: '11px 13px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 11,
                  textAlign: 'left',
                  boxShadow: '0 6px 18px rgba(37, 99, 235, 0.28)'
                }}
              >
                <FilePlus size={18} strokeWidth={2} style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.2 }}>Novo Projeto</div>
                  <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.78)', marginTop: 2 }}>
                    Nova cena em branco • Ctrl+N
                  </div>
                </div>
              </button>

              <button
                data-welcome-open="true"
                onClick={handleOpenExisting}
                style={{
                  width: '100%',
                  background: '#202531',
                  border: '1px solid #30384a',
                  color: '#e5e7eb',
                  padding: '10px 13px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 11,
                  textAlign: 'left'
                }}
              >
                <FolderOpen size={17} color="#93c5fd" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.2 }}>Abrir Projeto</div>
                  <div style={{ fontSize: 10.5, color: '#8b95a7', marginTop: 2 }}>
                    Arquivo .celsketch • Ctrl+O
                  </div>
                </div>
              </button>

              <button
                data-welcome-warmup="true"
                onClick={() => createWarmupScene()}
                title="Criar folha de exercícios: elipses, pontos para conectar, linhas retas H/V e curvas em S"
                style={{
                  width: '100%',
                  background: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.42)',
                  color: '#fde68a',
                  padding: '10px 13px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 11,
                  textAlign: 'left'
                }}
              >
                <Flame size={17} color="#fbbf24" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.2, color: '#fef3c7' }}>
                    Modo Aquecimento
                  </div>
                  <div style={{ fontSize: 10.5, color: '#d6b46c', marginTop: 2 }}>
                    Treino de traço e soltura
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Subtle Bottom Utilities */}
          <div style={{ borderTop: '1px solid #242936', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button
              onClick={() => setShowShortcutsModal(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#a3adc2',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                cursor: 'pointer',
                fontSize: 11.5,
                padding: '6px 6px',
                borderRadius: 6,
                textAlign: 'left'
              }}
            >
              <Keyboard size={14} color="#7c879c" />
              <span>Atalhos do teclado</span>
            </button>

            <button
              onClick={() => window.harmonyAPI?.openLauncher?.()}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#a3adc2',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                cursor: 'pointer',
                fontSize: 11.5,
                padding: '6px 6px',
                borderRadius: 6,
                textAlign: 'left'
              }}
            >
              <Download size={14} color="#7c879c" />
              <span>Launcher &amp; Atualizações</span>
            </button>

            <button
              onClick={() => window.harmonyAPI?.openPath('https://github.com/guilhermeaqw/CelSketch')}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#7c879c',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                cursor: 'pointer',
                fontSize: 11,
                padding: '5px 6px',
                borderRadius: 6,
                textAlign: 'left'
              }}
            >
              <Code2 size={13} color="#647086" />
              <span>GitHub (Open Source)</span>
            </button>
          </div>
        </aside>

        {/* Main Right Workspace: Recent Projects Gallery OR Intuitive First-Run Quick Start */}
        <main
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            background: '#1d2028',
            padding: '24px 28px',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {recentProjects.length === 0 ? (
            /* Intuitive Onboarding for New Users (Zero Clutter, 1-Click Start!) */
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                maxWidth: 660,
                margin: '0 auto',
                width: '100%',
                gap: 22
              }}
            >
              <div style={{ textAlign: 'center' }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#93c5fd',
                    background: 'rgba(58, 134, 255, 0.14)',
                    border: '1px solid rgba(58, 134, 255, 0.32)',
                    padding: '3px 10px',
                    borderRadius: 99,
                    marginBottom: 12
                  }}
                >
                  <Sparkles size={12} />
                  <span>Bem-vindo ao CelSketch</span>
                </div>
                <h1 style={{ fontSize: 22, fontWeight: 700, color: '#f8fafc', margin: 0, letterSpacing: '-0.3px' }}>
                  O que você quer criar hoje?
                </h1>
                <p style={{ fontSize: 12.5, color: '#8b95a7', margin: '8px 0 0', lineHeight: 1.5 }}>
                  Escolha um modelo rápido abaixo para começar com 1 clique, ou use o menu à esquerda para personalizar sua cena.
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, width: '100%' }}>
                <button
                  onClick={() => createNewScene('Cena_01', 1920, 1080, 24)}
                  style={{
                    background: '#222631',
                    border: '1px solid #32394a',
                    borderRadius: 10,
                    padding: '18px 14px',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 10,
                    color: '#e5e7eb',
                    textAlign: 'left'
                  }}
                >
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 8,
                      background: 'rgba(58, 134, 255, 0.18)',
                      color: '#60a5fa',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <Film size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>Animação Full HD</div>
                    <div style={{ fontSize: 11, color: '#8b95a7', marginTop: 3 }}>1920×1080 • 24 FPS</div>
                  </div>
                </button>

                <button
                  onClick={() => createNewScene('Shorts_01', 1080, 1920, 24)}
                  style={{
                    background: '#222631',
                    border: '1px solid #32394a',
                    borderRadius: 10,
                    padding: '18px 14px',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 10,
                    color: '#e5e7eb',
                    textAlign: 'left'
                  }}
                >
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 8,
                      background: 'rgba(168, 85, 247, 0.18)',
                      color: '#c084fc',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <Smartphone size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>Vertical 9:16</div>
                    <div style={{ fontSize: 11, color: '#8b95a7', marginTop: 3 }}>1080×1920 • Reels / Shorts</div>
                  </div>
                </button>

                <button
                  onClick={() => createWarmupScene()}
                  style={{
                    background: '#222631',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    borderRadius: 10,
                    padding: '18px 14px',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 10,
                    color: '#e5e7eb',
                    textAlign: 'left'
                  }}
                >
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 8,
                      background: 'rgba(245, 158, 11, 0.18)',
                      color: '#fbbf24',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <Flame size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#fef3c7' }}>Aquecimento</div>
                    <div style={{ fontSize: 11, color: '#b79e6b', marginTop: 3 }}>Elipses, retas e curvas</div>
                  </div>
                </button>
              </div>
            </div>
          ) : (
            /* Spacious Recent Projects Gallery */
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 16,
                  flexShrink: 0
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h2 style={{ fontSize: 16, fontWeight: 700, color: '#f1f5f9', margin: 0 }}>
                    Projetos Recentes
                  </h2>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      padding: '1px 7px',
                      borderRadius: 99,
                      background: '#262b38',
                      color: '#94a3b8'
                    }}
                  >
                    {recentProjects.length}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span style={{ fontSize: 11, color: '#6b7588' }}>
                    Passe o mouse para pré-visualizar{recentProjects.length > 1 ? ' • Arraste para ordenar' : ''}
                  </span>
                  <button
                    onClick={handleClearRecents}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#8b95a7',
                      fontSize: 11,
                      cursor: 'pointer',
                      padding: '2px 4px'
                    }}
                  >
                    Limpar lista
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', paddingRight: 4 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(218px, 1fr))',
                    gap: 16
                  }}
                >
                  {recentProjects.map((fp, idx) => {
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
                          if (el) cardRefs.current.set(idx, el);
                          else cardRefs.current.delete(idx);
                        }}
                        onPointerDown={(e) => startRecentDrag(idx, e)}
                        onClick={() => handleOpenRecent(fp)}
                        onMouseEnter={() => setHoveredPath(fp)}
                        onMouseLeave={() => setHoveredPath(null)}
                        title={`${fp}\nClique para abrir • Arraste para reorganizar`}
                        style={{
                          position: 'relative',
                          cursor: isBeingDragged ? 'grabbing' : 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          background: isDropTarget ? 'rgba(58, 134, 255, 0.14)' : '#232733',
                          border: `1px solid ${isHovered ? '#3a86ff' : isDropTarget ? '#3a86ff' : '#2f3545'}`,
                          borderRadius: 9,
                          overflow: 'hidden',
                          opacity: isBeingDragged ? 0.45 : 1,
                          boxShadow: isHovered ? '0 8px 22px rgba(0, 0, 0, 0.38)' : '0 2px 6px rgba(0, 0, 0, 0.2)',
                          transition: 'border-color 0.14s, box-shadow 0.14s, opacity 0.12s',
                          touchAction: 'none',
                          userSelect: 'none'
                        }}
                      >
                        {/* Thumbnail / Instant Animated Preview */}
                        <div
                          style={{
                            position: 'relative',
                            width: '100%',
                            aspectRatio: '16 / 9',
                            background: '#161920',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            overflow: 'hidden'
                          }}
                        >
                          {activeSrc ? (
                            <img
                              src={activeSrc}
                              alt={title}
                              draggable={false}
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'contain',
                                background: '#ffffff'
                              }}
                            />
                          ) : (
                            <FileImage size={34} strokeWidth={1.3} color="#5a6478" />
                          )}

                          {/* Hover Remove Button */}
                          {isHovered && (
                            <button
                              onClick={(e) => handleRemoveRecent(e, fp)}
                              title="Remover dos recentes"
                              style={{
                                position: 'absolute',
                                top: 7,
                                right: 7,
                                width: 22,
                                height: 22,
                                borderRadius: '50%',
                                border: '1px solid rgba(255,255,255,0.16)',
                                background: 'rgba(15, 23, 42, 0.82)',
                                color: '#e2e8f0',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                zIndex: 5
                              }}
                            >
                              <X size={12} />
                            </button>
                          )}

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

                        {/* Clean Card Meta Footer */}
                        <div style={{ padding: '9px 11px', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span
                            style={{
                              fontSize: 12.5,
                              fontWeight: 600,
                              color: '#f1f5f9',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {title}
                          </span>
                          {folder && (
                            <span
                              style={{
                                fontSize: 10.5,
                                color: '#788296',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                              }}
                            >
                              {folder}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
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
                ['[ / ´', 'Aumentar / Diminuir tamanho do pincel'],
                ['Q / Shift+Q', 'Laço Livre / Laço Poligonal'],
                ['Ctrl+Alt+G', 'Clipping Mask (Recorte na camada abaixo)'],
                ['Ctrl+E', 'Mesclar camadas selecionadas'],
                ['Ctrl+T / C', 'Transformar / Cortar tela (Crop)'],
                ['F1 / Space / R', 'Espelhar / Mover tela / Rotacionar tela'],
                ['Shift+Space / ← →', 'Play-Pause / Frame anterior e próximo'],
                ['Alt+N', 'Abrir / Fechar painel de Tarefas & Notas']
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

      {/* New Project Modal */}
      {showNewModal && (
        <div
          onClick={() => setShowNewModal(false)}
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
              width: 400,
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
              <span>Novo Projeto</span>
              <button className="icon-btn" onClick={() => setShowNewModal(false)}>
                <X size={14} />
              </button>
            </div>
            <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 11 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: '#9ca3af' }}>
                Nome da Cena
                <input
                  autoFocus
                  className="harmony-input"
                  value={sceneName}
                  onChange={(e) => setSceneName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') createNewScene(sceneName, width, height, fps);
                  }}
                  style={{ padding: '6px 8px' }}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    onClick={() => {
                      setWidth(p.w);
                      setHeight(p.h);
                    }}
                    className={`icon-btn ${width === p.w && height === p.h ? 'active' : ''}`}
                    style={{ height: 28, justifyContent: 'center', fontSize: 11 }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 74px', gap: 8 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 10.5, color: '#9ca3af', minWidth: 0 }}>
                  Largura (px)
                  <input
                    type="number"
                    className="harmony-input"
                    style={{ width: '100%', minWidth: 0 }}
                    value={width}
                    onChange={(e) => setWidth(Number(e.target.value) || 1920)}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 10.5, color: '#9ca3af', minWidth: 0 }}>
                  Altura (px)
                  <input
                    type="number"
                    className="harmony-input"
                    style={{ width: '100%', minWidth: 0 }}
                    value={height}
                    onChange={(e) => setHeight(Number(e.target.value) || 1080)}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 10.5, color: '#9ca3af', minWidth: 0 }}>
                  FPS
                  <input
                    type="number"
                    className="harmony-input"
                    style={{ width: '100%', minWidth: 0 }}
                    min={1}
                    max={120}
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value) || 24)}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button className="icon-btn" onClick={() => setShowNewModal(false)}>
                  Cancelar
                </button>
                <button
                  className="icon-btn active"
                  onClick={() => createNewScene(sceneName, width, height, fps)}
                  style={{ padding: '5px 18px', fontWeight: 600 }}
                >
                  Criar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
