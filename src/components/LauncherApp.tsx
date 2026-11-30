import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  ChevronRight,
  Code2,
  Download,
  FileImage,
  FilePlus,
  FolderOpen,
  Loader2,
  Minus,
  Play,
  RefreshCw,
  Rocket,
  Sparkles,
  X
} from 'lucide-react';
import type { InstallMode, UpdateCheckResult, UpdateDownloadProgress } from '../types/harmony';

const RELEASES_URL = 'https://github.com/guilhermeaqw/CelSketch/releases/latest';
const RECENT_KEY = 'celsketch_recent_projects';
const THUMBS_KEY = 'celsketch_recent_thumbs';

type UpdaterPhase =
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatReleaseDate(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

function loadRecentCards(): Array<{ path: string; name: string; folder: string; thumb: string | null }> {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const paths: unknown = raw ? JSON.parse(raw) : [];
    const thumbs: Record<string, string> = JSON.parse(localStorage.getItem(THUMBS_KEY) || '{}');
    if (!Array.isArray(paths)) return [];
    return paths
      .filter((p): p is string => typeof p === 'string' && p.length > 0)
      .slice(0, 3)
      .map((fp) => {
        const parts = fp.split(/[\\/]/).filter(Boolean);
        const fileName = parts[parts.length - 1] || fp;
        return {
          path: fp,
          name: fileName.replace(/\.(celsketch|nexo|hrm)$/i, ''),
          folder: parts.length > 1 ? parts[parts.length - 2] : '',
          thumb: typeof thumbs[fp] === 'string' ? thumbs[fp] : null
        };
      });
  } catch {
    return [];
  }
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) tokens.push(text.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith('**')) {
      tokens.push(
        <strong key={key++} style={{ color: '#f8fafc', fontWeight: 600 }}>
          {token.slice(2, -2)}
        </strong>
      );
    } else {
      tokens.push(
        <code
          key={key++}
          style={{
            background: 'rgba(59, 130, 246, 0.16)',
            color: '#93c5fd',
            padding: '1px 5px',
            borderRadius: 4,
            fontSize: 11,
            fontFamily: 'Consolas, monospace'
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) tokens.push(text.slice(lastIndex));
  return tokens;
}

const ReleaseNotesBody: React.FC<{ notes: string }> = ({ notes }) => {
  const lines = useMemo(() => (notes || '').split(/\r?\n/), [notes]);
  if (!notes.trim()) {
    return (
      <div style={{ color: '#64748b', fontSize: 12.5, lineHeight: 1.6 }}>
        Conecte-se à internet ou clique em verificar atualizações para carregar as notas oficiais de lançamento do GitHub.
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, lineHeight: 1.58, color: '#cbd5e1' }}>
      {lines.map((raw, idx) => {
        const line = raw.trim();
        if (!line) return <div key={idx} style={{ height: 4 }} />;
        if (line.startsWith('### ')) {
          return (
            <div key={idx} style={{ fontSize: 12.5, fontWeight: 700, color: '#7dd3fc', marginTop: 8 }}>
              {renderInlineMarkdown(line.slice(4))}
            </div>
          );
        }
        if (line.startsWith('## ') || line.startsWith('# ')) {
          return (
            <div key={idx} style={{ fontSize: 14, fontWeight: 700, color: '#f8fafc', marginTop: idx === 0 ? 0 : 10 }}>
              {renderInlineMarkdown(line.replace(/^#+\s*/, ''))}
            </div>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} style={{ display: 'flex', gap: 8, paddingLeft: 2 }}>
              <span style={{ color: '#3b82f6', fontWeight: 700 }}>•</span>
              <span>{renderInlineMarkdown(line.slice(2))}</span>
            </div>
          );
        }
        return <div key={idx}>{renderInlineMarkdown(line)}</div>;
      })}
    </div>
  );
};

export const LauncherApp: React.FC = () => {
  const [appVersion, setAppVersion] = useState('1.9.0');
  const [installMode, setInstallMode] = useState<InstallMode>('installed');
  const [editorOpen, setEditorOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<'general' | 'news'>('general');
  const [phase, setPhase] = useState<UpdaterPhase>('checking');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  const [autoLaunchPref, setAutoLaunchPref] = useState(false);
  const [autoLaunchCountdown, setAutoLaunchCountdown] = useState<number | null>(null);
  const autoLaunchCancelledRef = useRef(false);
  const recentCards = useMemo(() => loadRecentCards(), []);

  const runUpdateCheck = async (allowAutoLaunch = false) => {
    const api = window.harmonyAPI;
    if (!api?.checkForUpdates) {
      setPhase('up-to-date');
      return;
    }
    setPhase('checking');
    setErrorMsg(null);
    setProgress(null);

    try {
      const res = await api.checkForUpdates();
      setUpdateInfo(res);
      setAppVersion(res.currentVersion || appVersion);
      setInstallMode(res.installMode || installMode);

      if (res.error) {
        setErrorMsg(res.error);
        setPhase('error');
        return;
      }

      if (res.updateAvailable) {
        setPhase('available');
      } else {
        setPhase('up-to-date');
        if (allowAutoLaunch && !autoLaunchCancelledRef.current) {
          const prefs = await api.getLauncherPrefs?.();
          const info = await api.getAppInfo?.();
          if (prefs?.autoLaunchIfUpToDate && !info?.editorOpen) {
            setAutoLaunchCountdown(2);
          }
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível verificar atualizações.');
      setPhase('error');
    }
  };

  useEffect(() => {
    let active = true;
    const api = window.harmonyAPI;

    (async () => {
      if (api?.getAppInfo) {
        const info = await api.getAppInfo();
        if (!active) return;
        setAppVersion(info.version);
        setInstallMode(info.installMode);
        setEditorOpen(info.editorOpen);
      }
      if (api?.getLauncherPrefs) {
        const prefs = await api.getLauncherPrefs();
        if (!active) return;
        setAutoLaunchPref(Boolean(prefs?.autoLaunchIfUpToDate));
      }
      if (active) runUpdateCheck(true);
    })();

    const unsubProgress = api?.onUpdateProgress?.((p) => {
      if (active) setProgress(p);
    });
    return () => {
      active = false;
      unsubProgress?.();
    };
  }, []);

  useEffect(() => {
    if (autoLaunchCountdown === null) return;
    if (autoLaunchCountdown <= 0) {
      handleLaunchEditor();
      return;
    }
    const id = window.setTimeout(() => {
      setAutoLaunchCountdown((prev) => (prev === null ? null : prev - 1));
    }, 900);
    return () => window.clearTimeout(id);
  }, [autoLaunchCountdown]);

  const cancelAutoLaunch = () => {
    autoLaunchCancelledRef.current = true;
    setAutoLaunchCountdown(null);
  };

  const handleToggleAutoLaunch = async (checked: boolean) => {
    setAutoLaunchPref(checked);
    cancelAutoLaunch();
    await window.harmonyAPI?.setLauncherPrefs?.({ autoLaunchIfUpToDate: checked });
  };

  const handleLaunchEditor = async (projectPath?: string | null) => {
    if (launching) return;
    cancelAutoLaunch();
    setLaunching(true);
    try {
      await window.harmonyAPI?.launchEditor?.({ projectPath: projectPath || null });
    } catch {
      setLaunching(false);
    }
  };

  const handlePickProject = async () => {
    cancelAutoLaunch();
    const res = await window.harmonyAPI?.pickProjectFile?.();
    if (res && !res.canceled && res.filePath) {
      await handleLaunchEditor(res.filePath);
    }
  };

  const handleDownloadUpdate = async () => {
    cancelAutoLaunch();
    if (!updateInfo?.assetUrl || !updateInfo.assetName || !window.harmonyAPI?.downloadUpdate) {
      window.harmonyAPI?.openExternal(updateInfo?.htmlUrl || RELEASES_URL);
      return;
    }
    setPhase('downloading');
    setErrorMsg(null);
    setProgress({
      percent: 0,
      downloadedBytes: 0,
      totalBytes: updateInfo.assetSize || 0,
      speedBytesPerSec: 0,
      stage: 'downloading'
    });

    const res = await window.harmonyAPI.downloadUpdate(
      updateInfo.assetUrl,
      updateInfo.assetName,
      updateInfo.assetSha256
    );

    if (res.canceled) {
      setPhase('available');
      setProgress(null);
      return;
    }
    if (!res.ok || !res.filePath) {
      setErrorMsg(res.error || 'Falha ao baixar atualização.');
      setPhase('error');
      return;
    }

    setDownloadedPath(res.filePath);

    if (window.harmonyAPI?.installUpdate) {
      setPhase('installing');
      const installRes = await window.harmonyAPI.installUpdate(res.filePath, installMode);
      if (!installRes.ok) {
        setErrorMsg(installRes.error || 'Não foi possível aplicar a atualização.');
        setPhase(installRes.needsSave ? 'ready' : 'error');
      }
      return;
    }

    setPhase('ready');
  };

  const handleCancelDownload = async () => {
    await window.harmonyAPI?.cancelDownload?.();
    setPhase('available');
    setProgress(null);
  };

  const handleInstallNow = async () => {
    if (!downloadedPath || !window.harmonyAPI?.installUpdate) return;
    setPhase('installing');
    setErrorMsg(null);
    const res = await window.harmonyAPI.installUpdate(downloadedPath, installMode);
    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível aplicar a atualização.');
      setPhase(res.needsSave ? 'ready' : 'error');
    }
  };

  const isBusyUpdating = phase === 'downloading' || phase === 'installing';

  return (
    <div
      data-launcher-shell="true"
      style={{
        width: '100vw',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        background:
          'radial-gradient(ellipse 85% 60% at 85% 110%, rgba(37, 99, 235, 0.30) 0%, transparent 60%), radial-gradient(ellipse 70% 55% at 10% -15%, rgba(56, 189, 248, 0.14) 0%, transparent 55%), linear-gradient(160deg, #0b1220 0%, #0d1424 55%, #090e1a 100%)',
        color: '#e2e8f0',
        border: '1px solid rgba(148, 163, 184, 0.14)',
        boxSizing: 'border-box',
        userSelect: 'none',
        fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif'
      }}
    >
      <style>{`
        @keyframes cs-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .cs-spin { animation: cs-spin 1s linear infinite; }
        .cs-btn {
          transition: transform 0.12s ease, filter 0.15s ease, background 0.15s ease, border-color 0.15s ease;
          cursor: pointer;
        }
        .cs-btn:hover:not(:disabled) { filter: brightness(1.08); }
        .cs-btn:active:not(:disabled) { transform: scale(0.985); }
        .cs-btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .cs-card {
          transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.16s ease;
          cursor: pointer;
        }
        .cs-card:hover {
          transform: translateY(-2px);
          border-color: rgba(59, 130, 246, 0.55) !important;
          box-shadow: 0 10px 26px rgba(2, 6, 23, 0.55);
        }
        .cs-tab {
          background: transparent;
          border: none;
          font-size: 12.5px;
          font-weight: 600;
          padding: 6px 2px;
          cursor: pointer;
          position: relative;
          transition: color 0.14s ease;
        }
        .cs-tab:hover { color: #f8fafc !important; }
        .cs-scroll::-webkit-scrollbar { width: 5px; }
        .cs-scroll::-webkit-scrollbar-track { background: rgba(255,255,255,0.03); border-radius: 99px; }
        .cs-scroll::-webkit-scrollbar-thumb { background: rgba(59,130,246,0.45); border-radius: 99px; }
      `}</style>

      {/* Top Glass Header Strip (Ankama-inspired: Brand + Geral / Novidades tabs + Bell + Window Controls) */}
      <header
        className="drag-region"
        style={{
          height: 50,
          padding: '0 16px 0 22px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid rgba(148, 163, 184, 0.09)',
          background: 'rgba(9, 14, 26, 0.45)',
          backdropFilter: 'blur(12px)',
          flexShrink: 0
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 26 }}>
          {/* Brand */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <img
              src="./icon.png"
              alt="CelSketch"
              style={{ width: 22, height: 22, borderRadius: 6, objectFit: 'cover' }}
            />
            <span style={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc', letterSpacing: '-0.1px' }}>
              CelSketch
            </span>
          </div>

          {/* Clean Top Nav Tabs */}
          <nav className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <button
              className="cs-tab"
              data-launcher-tab="general"
              onClick={() => setActiveTab('general')}
              style={{ color: activeTab === 'general' ? '#ffffff' : '#7c8ba1' }}
            >
              Geral
              {activeTab === 'general' && (
                <span
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: -11,
                    height: 2,
                    borderRadius: 99,
                    background: '#3b82f6'
                  }}
                />
              )}
            </button>
            <button
              className="cs-tab"
              data-launcher-tab="news"
              onClick={() => setActiveTab('news')}
              style={{
                color: activeTab === 'news' ? '#ffffff' : '#7c8ba1',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <span>Novidades</span>
              {phase === 'available' && (
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 99,
                    background: '#38bdf8',
                    boxShadow: '0 0 8px rgba(56, 189, 248, 0.85)'
                  }}
                />
              )}
              {activeTab === 'news' && (
                <span
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: -11,
                    height: 2,
                    borderRadius: 99,
                    background: '#3b82f6'
                  }}
                />
              )}
            </button>
          </nav>
        </div>

        {/* Right Controls */}
        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="cs-btn"
            disabled={isBusyUpdating || phase === 'checking'}
            onClick={() => runUpdateCheck(false)}
            title="Verificar atualizações"
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.14)',
              background: phase === 'available' ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255,255,255,0.04)',
              color: phase === 'available' ? '#7dd3fc' : '#94a3b8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            {phase === 'checking' ? <Loader2 size={13} className="cs-spin" /> : <Bell size={13} />}
          </button>
          <button
            className="cs-btn"
            title="Minimizar"
            onClick={() => window.harmonyAPI?.minimize()}
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              color: '#8b9ab0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Minus size={14} />
          </button>
          <button
            className="cs-btn"
            title="Fechar"
            onClick={() => window.harmonyAPI?.close()}
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              color: '#8b9ab0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#dc2626';
              e.currentTarget.style.color = '#ffffff';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = '#8b9ab0';
            }}
          >
            <X size={14} />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        style={{
          flex: 1,
          minHeight: 0,
          padding: '18px 22px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          overflow: 'hidden'
        }}
      >
        {activeTab === 'general' ? (
          <>
            {/* HERO SHOWCASE CARD (Ankama-inspired pure-CSS gradient + clean geometric cel-grid SVG — ZERO AI art!) */}
            <section
              data-launcher-hero="true"
              style={{
                position: 'relative',
                borderRadius: 16,
                padding: '22px 24px 20px',
                background:
                  'radial-gradient(circle at 88% 24%, rgba(56, 189, 248, 0.28) 0%, rgba(37, 99, 235, 0.16) 36%, transparent 64%), linear-gradient(128deg, #1b3668 0%, #152548 48%, #101930 100%)',
                border: '1px solid rgba(147, 197, 253, 0.20)',
                boxShadow: '0 18px 44px rgba(2, 6, 23, 0.52)',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                minHeight: 218
              }}
            >
              {/* Subtle Pure-Vector 2D Animation Grid & Timeline Graphic (Right Side Decorative Geometry) */}
              <svg
                aria-hidden="true"
                viewBox="0 0 360 220"
                style={{
                  position: 'absolute',
                  right: -6,
                  top: 0,
                  height: '100%',
                  width: 340,
                  opacity: 0.28,
                  pointerEvents: 'none'
                }}
              >
                <defs>
                  <linearGradient id="cs-arc" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.9" />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity="0.1" />
                  </linearGradient>
                </defs>
                {/* 12-Field Animation Perspective Grid */}
                <g stroke="#93c5fd" strokeOpacity="0.22" strokeWidth="1" fill="none">
                  <rect x="74" y="24" width="248" height="140" rx="10" />
                  <line x1="74" y1="94" x2="322" y2="94" strokeDasharray="4 4" />
                  <line x1="198" y1="24" x2="198" y2="164" strokeDasharray="4 4" />
                  <rect x="114" y="46" width="168" height="96" rx="6" strokeOpacity="0.32" />
                </g>
                {/* Onion-Skin Arc Keyframes */}
                <path d="M96 142 Q 186 38 296 92" fill="none" stroke="url(#cs-arc)" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="134" cy="108" r="14" fill="none" stroke="#38bdf8" strokeOpacity="0.32" strokeWidth="1.5" />
                <circle cx="188" cy="79" r="16" fill="none" stroke="#60a5fa" strokeOpacity="0.52" strokeWidth="1.8" />
                <circle cx="246" cy="80" r="18" fill="rgba(56,189,248,0.14)" stroke="#93c5fd" strokeWidth="2" />
                {/* Stylized Minimal Timeline Strip */}
                <g transform="translate(86, 178)">
                  {[0, 26, 52, 78, 104, 130, 156, 182, 208].map((x, idx) => (
                    <rect
                      key={x}
                      x={x}
                      y={0}
                      width={20}
                      height={14}
                      rx={3}
                      fill={idx === 2 || idx === 5 ? '#3b82f6' : 'rgba(148,163,184,0.2)'}
                      fillOpacity={idx === 2 || idx === 5 ? 0.75 : 0.4}
                    />
                  ))}
                </g>
              </svg>

              {/* Top Hero Row: Icon Badge + Live Update Status Pill */}
              <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <img
                    src="./icon.png"
                    alt="CelSketch"
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 8,
                      boxShadow: '0 4px 14px rgba(0,0,0,0.35)'
                    }}
                  />
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '3px 9px',
                      borderRadius: 99,
                      background:
                        phase === 'available'
                          ? 'rgba(56, 189, 248, 0.22)'
                          : phase === 'error'
                          ? 'rgba(245, 158, 11, 0.2)'
                          : 'rgba(15, 23, 42, 0.55)',
                      border:
                        phase === 'available'
                          ? '1px solid rgba(56, 189, 248, 0.5)'
                          : phase === 'error'
                          ? '1px solid rgba(245, 158, 11, 0.45)'
                          : '1px solid rgba(148, 163, 184, 0.22)',
                      color:
                        phase === 'available'
                          ? '#7dd3fc'
                          : phase === 'error'
                          ? '#fcd34d'
                          : phase === 'up-to-date'
                          ? '#6ee7b7'
                          : '#cbd5e1',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5
                    }}
                  >
                    {phase === 'checking' && <Loader2 size={11} className="cs-spin" />}
                    {phase === 'up-to-date' && <Check size={11} strokeWidth={2.8} />}
                    {phase === 'available' && <Sparkles size={11} />}
                    {phase === 'error' && <AlertCircle size={11} />}
                    <span>
                      {phase === 'checking' && `Verificando • v${appVersion}`}
                      {phase === 'up-to-date' && `Atualizado • v${appVersion}`}
                      {phase === 'available' &&
                        `Atualização v${updateInfo?.latestVersion} disponível${
                          updateInfo?.assetSize ? ` • ${formatBytes(updateInfo.assetSize)}` : ''
                        }`}
                      {phase === 'downloading' && `Baixando v${updateInfo?.latestVersion} (${progress?.percent ?? 0}%)`}
                      {phase === 'ready' && `v${updateInfo?.latestVersion} pronta para instalar`}
                      {phase === 'installing' && 'Aplicando atualização...'}
                      {phase === 'error' && `Offline • v${appVersion}`}
                    </span>
                  </span>
                </div>

                {phase === 'available' && (
                  <button
                    className="cs-btn"
                    onClick={() => setActiveTab('news')}
                    style={{
                      background: 'rgba(15, 23, 42, 0.55)',
                      border: '1px solid rgba(148, 163, 184, 0.22)',
                      borderRadius: 99,
                      color: '#cbd5e1',
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '4px 10px'
                    }}
                  >
                    Ver novidades ›
                  </button>
                )}
              </div>

              {/* Center Hero Title & Description */}
              <div style={{ position: 'relative', zIndex: 2, maxWidth: 440, margin: '10px 0 14px' }}>
                <div style={{ fontSize: 28, fontWeight: 800, color: '#ffffff', letterSpacing: '-0.5px', lineHeight: 1.1 }}>
                  CelSketch
                </div>
                <p style={{ margin: '7px 0 0', fontSize: 12.5, color: '#bfd2ee', lineHeight: 1.5 }}>
                  Estúdio de animação 2D e desenho digital com preenchimento inteligente, timeline fluida, câmera 2D e referências por cena.
                </p>
              </div>

              {/* Bottom Hero CTA Row (Ankama signature cobalt blue button + status/secondary) */}
              <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                {phase === 'downloading' ? (
                  <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#e2e8f0', fontWeight: 600 }}>
                      <span>
                        {progress?.stage === 'verifying'
                          ? 'Verificando integridade SHA-256...'
                          : `Baixando v${updateInfo?.latestVersion}...`}
                      </span>
                      <span style={{ color: '#7dd3fc' }}>{progress?.percent ?? 0}%</span>
                    </div>
                    <div style={{ width: '100%', height: 6, borderRadius: 99, background: 'rgba(15, 23, 42, 0.65)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.max(4, progress?.percent ?? 0)}%`,
                          height: '100%',
                          borderRadius: 99,
                          background: 'linear-gradient(90deg, #3b82f6, #38bdf8)',
                          transition: 'width 0.14s ease-out'
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#94a3b8' }}>
                      <span>
                        {formatBytes(progress?.downloadedBytes || 0)}
                        {progress?.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ''}
                        {progress?.speedBytesPerSec ? ` • ${formatBytes(progress.speedBytesPerSec)}/s` : ''}
                      </span>
                      <button
                        className="cs-btn"
                        onClick={handleCancelDownload}
                        style={{ background: 'none', border: 'none', color: '#cbd5e1', fontSize: 11, fontWeight: 600 }}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : phase === 'available' && updateInfo ? (
                  <>
                    <button
                      className="cs-btn"
                      onClick={handleDownloadUpdate}
                      style={{
                        height: 40,
                        padding: '0 22px',
                        borderRadius: 10,
                        border: 'none',
                        background: 'linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)',
                        color: '#ffffff',
                        fontSize: 13,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        boxShadow: '0 8px 22px rgba(37, 99, 235, 0.42)'
                      }}
                    >
                      <Download size={15} />
                      <span>Atualizar para v{updateInfo.latestVersion}</span>
                    </button>
                    <button
                      className="cs-btn"
                      disabled={launching}
                      onClick={() => handleLaunchEditor(null)}
                      style={{
                        height: 40,
                        padding: '0 16px',
                        borderRadius: 10,
                        border: '1px solid rgba(148, 163, 184, 0.25)',
                        background: 'rgba(15, 23, 42, 0.45)',
                        color: '#e2e8f0',
                        fontSize: 12.5,
                        fontWeight: 600
                      }}
                    >
                      {editorOpen ? 'Voltar ao Editor' : 'Abrir CelSketch'}
                    </button>
                  </>
                ) : phase === 'ready' ? (
                  <>
                    <button
                      className="cs-btn"
                      onClick={handleInstallNow}
                      style={{
                        height: 40,
                        padding: '0 22px',
                        borderRadius: 10,
                        border: 'none',
                        background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
                        color: '#ffffff',
                        fontSize: 13,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        boxShadow: '0 8px 22px rgba(16, 185, 129, 0.35)'
                      }}
                    >
                      <Rocket size={15} />
                      <span>Instalar e Reiniciar</span>
                    </button>
                    {errorMsg && <span style={{ fontSize: 11.5, color: '#fca5a5' }}>{errorMsg}</span>}
                  </>
                ) : (
                  <>
                    <button
                      data-launcher-open-btn="true"
                      className="cs-btn"
                      disabled={launching || isBusyUpdating}
                      onClick={() => handleLaunchEditor(null)}
                      style={{
                        height: 40,
                        padding: '0 24px',
                        borderRadius: 10,
                        border: 'none',
                        background: 'linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)',
                        color: '#ffffff',
                        fontSize: 13.5,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        boxShadow: '0 8px 24px rgba(37, 99, 235, 0.44)'
                      }}
                    >
                      {launching || phase === 'installing' ? (
                        <Loader2 size={15} className="cs-spin" />
                      ) : (
                        <Play size={14} fill="currentColor" />
                      )}
                      <span>{launching ? 'Abrindo...' : editorOpen ? 'Voltar ao Editor' : 'Abrir CelSketch'}</span>
                    </button>

                    <button
                      className="cs-btn"
                      disabled={launching || isBusyUpdating}
                      onClick={handlePickProject}
                      style={{
                        height: 40,
                        padding: '0 15px',
                        borderRadius: 10,
                        border: '1px solid rgba(148, 163, 184, 0.24)',
                        background: 'rgba(15, 23, 42, 0.42)',
                        color: '#dbeafe',
                        fontSize: 12.5,
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7
                      }}
                    >
                      <FolderOpen size={14} color="#7dd3fc" />
                      <span>Abrir arquivo</span>
                    </button>

                    {autoLaunchCountdown !== null && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: '#93c5fd' }}>
                        <span>Abrindo em {autoLaunchCountdown}s...</span>
                        <button
                          className="cs-btn"
                          onClick={cancelAutoLaunch}
                          style={{ background: 'none', border: 'none', color: '#f8fafc', fontSize: 11.5, textDecoration: 'underline' }}
                        >
                          Cancelar
                        </button>
                      </div>
                    )}

                    {phase === 'error' && errorMsg && (
                      <button
                        className="cs-btn"
                        onClick={() => runUpdateCheck(false)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#fcd34d',
                          fontSize: 11.5,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5
                        }}
                      >
                        <RefreshCw size={12} />
                        <span>Tentar atualizar novamente</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>

            {/* BOTTOM ROW: "Continuar cenas" (Ankama "Resume my games" vibe using user's OWN real thumbnails!) */}
            <section style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: '#f1f5f9' }}>
                    {recentCards.length > 0 ? 'Continuar cenas' : 'Acesso rápido'}
                  </span>
                  {recentCards.length > 0 && (
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: '1px 7px',
                        borderRadius: 99,
                        background: 'rgba(148, 163, 184, 0.14)',
                        color: '#94a3b8'
                      }}
                    >
                      {recentCards.length}
                    </span>
                  )}
                </div>

                <button
                  className="cs-btn"
                  disabled={launching || isBusyUpdating}
                  onClick={handlePickProject}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#60a5fa',
                    fontSize: 11.5,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 2
                  }}
                >
                  <span>Explorar arquivos</span>
                  <ChevronRight size={13} />
                </button>
              </div>

              <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
                {recentCards.length > 0 ? (
                  <>
                    {recentCards.map((card) => (
                      <button
                        key={card.path}
                        className="cs-card"
                        disabled={launching || isBusyUpdating}
                        onClick={() => handleLaunchEditor(card.path)}
                        title={card.path}
                        style={{
                          position: 'relative',
                          borderRadius: 12,
                          border: '1px solid rgba(148, 163, 184, 0.14)',
                          background: '#111a2e',
                          overflow: 'hidden',
                          padding: 0,
                          textAlign: 'left',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'flex-end',
                          height: '100%',
                          minHeight: 114
                        }}
                      >
                        {card.thumb ? (
                          <img
                            src={card.thumb}
                            alt={card.name}
                            draggable={false}
                            style={{
                              position: 'absolute',
                              inset: 0,
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover',
                              opacity: 0.72
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              position: 'absolute',
                              inset: 0,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              background: 'linear-gradient(145deg, #16223a 0%, #0f172a 100%)',
                              color: '#3b4c6b'
                            }}
                          >
                            <FileImage size={30} strokeWidth={1.4} />
                          </div>
                        )}
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            background:
                              'linear-gradient(180deg, rgba(10,16,30,0.12) 0%, rgba(10,16,30,0.55) 52%, rgba(9,13,24,0.94) 100%)',
                            pointerEvents: 'none'
                          }}
                        />
                        <div style={{ position: 'relative', zIndex: 2, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span
                            style={{
                              fontSize: 12.5,
                              fontWeight: 700,
                              color: '#f8fafc',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {card.name}
                          </span>
                          <span
                            style={{
                              fontSize: 10.5,
                              color: '#94a3b8',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {card.folder || '.celsketch'}
                          </span>
                        </div>
                      </button>
                    ))}
                    {recentCards.length < 3 &&
                      Array.from({ length: 3 - recentCards.length }).map((_, idx) => (
                        <button
                          key={`slot-${idx}`}
                          className="cs-card"
                          disabled={launching || isBusyUpdating}
                          onClick={idx === 0 ? () => handleLaunchEditor(null) : handlePickProject}
                          style={{
                            borderRadius: 12,
                            border: '1px dashed rgba(148, 163, 184, 0.22)',
                            background: 'rgba(15, 23, 42, 0.45)',
                            color: '#94a3b8',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 7,
                            padding: 12
                          }}
                        >
                          {idx === 0 ? <FilePlus size={20} color="#60a5fa" /> : <FolderOpen size={20} color="#60a5fa" />}
                          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#cbd5e1' }}>
                            {idx === 0 ? 'Nova Cena' : 'Abrir .celsketch'}
                          </span>
                        </button>
                      ))}
                  </>
                ) : (
                  <>
                    <button
                      className="cs-card"
                      disabled={launching || isBusyUpdating}
                      onClick={() => handleLaunchEditor(null)}
                      style={{
                        borderRadius: 12,
                        border: '1px solid rgba(148, 163, 184, 0.14)',
                        background: 'linear-gradient(145deg, rgba(30, 58, 138, 0.34), rgba(15, 23, 42, 0.72))',
                        padding: '14px 15px',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between'
                      }}
                    >
                      <FilePlus size={20} color="#60a5fa" />
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc' }}>Nova Cena</div>
                        <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 2 }}>Abrir tela inicial do estúdio</div>
                      </div>
                    </button>
                    <button
                      className="cs-card"
                      disabled={launching || isBusyUpdating}
                      onClick={handlePickProject}
                      style={{
                        borderRadius: 12,
                        border: '1px solid rgba(148, 163, 184, 0.14)',
                        background: 'rgba(17, 25, 44, 0.72)',
                        padding: '14px 15px',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between'
                      }}
                    >
                      <FolderOpen size={20} color="#38bdf8" />
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc' }}>Abrir .celsketch</div>
                        <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 2 }}>Escolher cena no computador</div>
                      </div>
                    </button>
                    <button
                      className="cs-card"
                      onClick={() => setActiveTab('news')}
                      style={{
                        borderRadius: 12,
                        border: '1px solid rgba(148, 163, 184, 0.14)',
                        background: 'rgba(17, 25, 44, 0.72)',
                        padding: '14px 15px',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between'
                      }}
                    >
                      <Sparkles size={20} color="#818cf8" />
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc' }}>Notas da Versão</div>
                        <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 2 }}>Ver melhorias da v{appVersion}</div>
                      </div>
                    </button>
                  </>
                )}
              </div>
            </section>
          </>
        ) : (
          /* NOVIDADES TAB: Clean Full-Pane Glass Release Notes */
          <section
            data-launcher-news="true"
            style={{
              flex: 1,
              minHeight: 0,
              borderRadius: 14,
              border: '1px solid rgba(148, 163, 184, 0.14)',
              background: 'rgba(14, 22, 40, 0.72)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            }}
          >
            <div
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid rgba(148, 163, 184, 0.10)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12
              }}
            >
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: '#f8fafc' }}>
                  {updateInfo?.releaseName || `CelSketch v${appVersion}`}
                </div>
                {updateInfo?.publishedAt && (
                  <div style={{ fontSize: 11, color: '#7c8ba1', marginTop: 2 }}>
                    Publicado em {formatReleaseDate(updateInfo.publishedAt)}
                  </div>
                )}
              </div>
              <button
                className="cs-btn"
                onClick={() => window.harmonyAPI?.openExternal?.(updateInfo?.htmlUrl || RELEASES_URL)}
                style={{
                  background: 'rgba(59, 130, 246, 0.16)',
                  border: '1px solid rgba(59, 130, 246, 0.35)',
                  color: '#93c5fd',
                  borderRadius: 8,
                  padding: '5px 11px',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6
                }}
              >
                <Code2 size={13} />
                <span>Ver no GitHub</span>
              </button>
            </div>
            <div className="cs-scroll" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
              <ReleaseNotesBody notes={updateInfo?.releaseNotes || ''} />
            </div>
          </section>
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer
        style={{
          height: 36,
          padding: '0 22px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderTop: '1px solid rgba(148, 163, 184, 0.08)',
          background: 'rgba(8, 12, 22, 0.5)',
          fontSize: 11,
          color: '#7c8ba1',
          flexShrink: 0
        }}
      >
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={autoLaunchPref}
            onChange={(e) => handleToggleAutoLaunch(e.target.checked)}
            style={{ accentColor: '#3b82f6', width: 13, height: 13, cursor: 'pointer' }}
          />
          <span>Abrir direto quando atualizado</span>
        </label>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            className="cs-btn"
            onClick={() => window.harmonyAPI?.openExternal?.(RELEASES_URL)}
            style={{ background: 'none', border: 'none', color: '#7c8ba1', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <Code2 size={12} />
            <span>GitHub</span>
          </button>
          <span style={{ opacity: 0.4 }}>•</span>
          <span>v{appVersion}</span>
        </div>
      </footer>
    </div>
  );
};

export default LauncherApp;
