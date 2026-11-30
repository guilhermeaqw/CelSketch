import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Download,
  FolderOpen,
  Layers,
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

type UpdaterPhase =
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';

interface PatchSection {
  title: string;
  bullets: string[];
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatReleaseDate(iso?: string): string {
  if (!iso) return 'Última versão';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Última versão';
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return 'Última versão';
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
        <strong key={key++} style={{ color: '#f8fafc', fontWeight: 700 }}>
          {token.slice(2, -2)}
        </strong>
      );
    } else {
      tokens.push(
        <code
          key={key++}
          style={{
            background: 'rgba(244, 63, 94, 0.16)',
            color: '#fda4af',
            padding: '1px 5px',
            borderRadius: 4,
            fontSize: 10.5,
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

const FALLBACK_SECTIONS: PatchSection[] = [
  {
    title: 'Estúdio Completo de Animação 2D',
    bullets: [
      'Preenchimento Inteligente com modo Clicar Fora, Circular e Pincel Mágico.',
      'Clipping Mask com feedback visual imediato (Ctrl+Alt+G) e Mesclar Camadas (Ctrl+E).'
    ]
  },
  {
    title: 'Organização & Fluxo Profissional',
    bullets: [
      'Painel acoplável de Tarefas & Notas com categorias personalizadas e múltiplos checklists.',
      'Pranchetas de Referência independentes por cena salvas dentro de cada .celsketch.'
    ]
  },
  {
    title: 'Exportação & Desempenho',
    bullets: [
      'Exportação em GIF de alta qualidade com controle de otimização de 0% a 100%, MP4 e PNG.',
      'Tela Inicial rápida com prévias animadas instantâneas em cache.'
    ]
  }
];

function parsePatchSections(notes: string): { intro: string[]; sections: PatchSection[] } {
  const rawLines = (notes || '').split(/\r?\n/);
  const intro: string[] = [];
  const sections: PatchSection[] = [];
  let current: PatchSection | null = null;

  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      // Skip top-level "Novidades da vX.Y.Z" banner since header already displays it
      continue;
    }
    if (line.startsWith('### ')) {
      current = { title: line.slice(4).trim(), bullets: [] };
      sections.push(current);
      continue;
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      const content = line.slice(2).trim();
      if (!current) {
        current = { title: 'Principais Mudanças', bullets: [] };
        sections.push(current);
      }
      current.bullets.push(content);
      continue;
    }
    if (current) {
      current.bullets.push(line);
    } else {
      intro.push(line);
    }
  }

  return {
    intro,
    sections: sections.length > 0 ? sections : FALLBACK_SECTIONS
  };
}

export const LauncherApp: React.FC = () => {
  const [appVersion, setAppVersion] = useState('1.8.4');
  const [installMode, setInstallMode] = useState<InstallMode>('installed');
  const [editorOpen, setEditorOpen] = useState(false);

  const [phase, setPhase] = useState<UpdaterPhase>('checking');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [notesCollapsed, setNotesCollapsed] = useState(false);

  const [autoLaunchPref, setAutoLaunchPref] = useState(false);
  const [autoLaunchCountdown, setAutoLaunchCountdown] = useState<number | null>(null);
  const autoLaunchCancelledRef = useRef(false);
  const recentFiles = useMemo(() => {
    try {
      const raw = localStorage.getItem('celsketch_recent_projects');
      const list: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string').slice(0, 2) : [];
    } catch {
      return [];
    }
  }, []);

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
  const parsedNotes = useMemo(
    () => parsePatchSections(updateInfo?.releaseNotes || ''),
    [updateInfo?.releaseNotes]
  );
  const displayVersion = updateInfo?.latestVersion || appVersion;

  return (
    <div
      data-launcher-shell="true"
      style={{
        width: '100vw',
        height: '100vh',
        position: 'relative',
        overflow: 'hidden',
        background: '#0e1018',
        color: '#f8fafc',
        userSelect: 'none',
        fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif'
      }}
    >
      <style>{`
        @keyframes cs-launcher-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .cs-spin { animation: cs-launcher-spin 1s linear infinite; }
        .cs-cta {
          transition: transform 0.12s ease, filter 0.15s ease, box-shadow 0.16s ease;
          cursor: pointer;
        }
        .cs-cta:hover:not(:disabled) { filter: brightness(1.07); transform: translateY(-1px); }
        .cs-cta:active:not(:disabled) { transform: scale(0.985); }
        .cs-cta:disabled { opacity: 0.5; cursor: not-allowed; }
        .cs-light-btn {
          transition: background 0.14s ease, border-color 0.14s ease;
          cursor: pointer;
        }
        .cs-light-btn:hover:not(:disabled) {
          background: #eef2f7 !important;
          border-color: #cbd5e1 !important;
        }
        .cs-win-pill {
          transition: background 0.14s ease, color 0.14s ease;
          cursor: pointer;
        }
        .cs-win-pill:hover {
          background: rgba(255, 255, 255, 0.16) !important;
          color: #ffffff !important;
        }
        .cs-win-pill-close:hover {
          background: #e11d48 !important;
          color: #ffffff !important;
        }
        .cs-notes-scroll::-webkit-scrollbar {
          width: 4px;
        }
        .cs-notes-scroll::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.05);
          border-radius: 99px;
        }
        .cs-notes-scroll::-webkit-scrollbar-thumb {
          background: #e11d48;
          border-radius: 99px;
        }
      `}</style>

      {/* Full-bleed Bespoke Twilight Anime Studio Backdrop */}
      <img
        src="./launcher-bg.jpg"
        alt=""
        draggable={false}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: 'center center',
          pointerEvents: 'none'
        }}
      />

      {/* Atmospheric Depth Gradient Overlay */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(135deg, rgba(10, 12, 22, 0.45) 0%, rgba(16, 14, 30, 0.28) 48%, rgba(8, 10, 18, 0.62) 100%)',
          pointerEvents: 'none'
        }}
      />

      {/* Frameless Drag Region + Floating Minimal Window Controls (Top-Right) */}
      <div
        className="drag-region"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 48,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          padding: '0 16px',
          zIndex: 30
        }}
      >
        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="cs-win-pill"
            disabled={isBusyUpdating || phase === 'checking'}
            onClick={() => runUpdateCheck(false)}
            title="Verificar atualizações"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.14)',
              background: 'rgba(13, 15, 23, 0.72)',
              backdropFilter: 'blur(10px)',
              color: '#cbd5e1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <RefreshCw size={13} className={phase === 'checking' ? 'cs-spin' : undefined} />
          </button>
          <button
            className="cs-win-pill"
            onClick={() => window.harmonyAPI?.minimize()}
            title="Minimizar"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.14)',
              background: 'rgba(13, 15, 23, 0.72)',
              backdropFilter: 'blur(10px)',
              color: '#cbd5e1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Minus size={14} />
          </button>
          <button
            className="cs-win-pill cs-win-pill-close"
            onClick={() => window.harmonyAPI?.close()}
            title="Fechar"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.14)',
              background: 'rgba(13, 15, 23, 0.72)',
              backdropFilter: 'blur(10px)',
              color: '#cbd5e1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Main Content Layer: Left Crisp Editorial Card + Right Dark Glass Patch Notes Card */}
      <div
        style={{
          position: 'relative',
          zIndex: 10,
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'stretch',
          padding: '22px 24px 22px 22px',
          gap: 18,
          boxSizing: 'border-box'
        }}
      >
        {/* LEFT CARD: Crisp Editorial Action Card (Riot Client inspired) */}
        <section
          data-launcher-card="left"
          style={{
            width: 314,
            flexShrink: 0,
            background: '#fafafb',
            color: '#111318',
            borderRadius: 16,
            padding: '26px 24px 20px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            boxShadow: '0 24px 58px rgba(0, 0, 0, 0.58), 0 0 0 1px rgba(255,255,255,0.22)'
          }}
        >
          {/* Top Brand + Display Typography */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <img
                  src="./icon.png"
                  alt="CelSketch"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 7,
                    boxShadow: '0 3px 10px rgba(0,0,0,0.18)'
                  }}
                />
                <span
                  style={{
                    fontSize: 13.5,
                    fontWeight: 900,
                    letterSpacing: '0.07em',
                    color: '#e11d48',
                    textTransform: 'uppercase'
                  }}
                >
                  CelSketch
                </span>
              </div>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: '#475569',
                  background: '#edf0f5',
                  padding: '2px 8px',
                  borderRadius: 99
                }}
              >
                v{appVersion}
              </span>
            </div>

            {/* Bold Editorial Display Headline */}
            <div
              style={{
                fontSize: 32,
                fontWeight: 900,
                lineHeight: 0.98,
                letterSpacing: '-1px',
                textTransform: 'uppercase',
                color: '#0f172a',
                marginTop: 4
              }}
            >
              <div>
                CRIE <span style={{ color: '#e11d48' }}>CENAS</span>
              </div>
              <div>ALÉM DO</div>
              <div>QUADRO.</div>
            </div>

            {/* Live Update Status Box */}
            <div
              style={{
                background: '#f1f3f7',
                border: '1px solid #e2e8f0',
                borderRadius: 10,
                padding: '11px 12px',
                minHeight: 54,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: 6
              }}
            >
              {phase === 'checking' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#475569', fontSize: 12, fontWeight: 600 }}>
                  <Loader2 size={14} color="#e11d48" className="cs-spin" />
                  <span>Verificando atualizações...</span>
                </div>
              )}

              {phase === 'up-to-date' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#059669', fontSize: 12, fontWeight: 700 }}>
                    <Check size={14} strokeWidth={2.8} />
                    <span>Atualizado na versão mais recente</span>
                  </div>
                  {autoLaunchCountdown !== null && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: '#64748b' }}>
                      <span>Abrindo estúdio em {autoLaunchCountdown}s...</span>
                      <button
                        onClick={cancelAutoLaunch}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#e11d48',
                          fontWeight: 700,
                          fontSize: 11,
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              )}

              {phase === 'available' && updateInfo && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#be123c', fontSize: 12, fontWeight: 700 }}>
                    <Sparkles size={13} />
                    <span>Nova versão v{updateInfo.latestVersion} pronta</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    Download rápido{updateInfo.assetSize > 0 ? ` • ${formatBytes(updateInfo.assetSize)}` : ''}
                  </div>
                </div>
              )}

              {phase === 'downloading' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: '#1e293b' }}>
                    <span>
                      {progress?.stage === 'verifying'
                        ? 'Verificando integridade...'
                        : `Baixando v${updateInfo?.latestVersion}...`}
                    </span>
                    <span style={{ color: '#e11d48' }}>{progress?.percent ?? 0}%</span>
                  </div>
                  <div style={{ width: '100%', height: 5, borderRadius: 99, background: '#dde3ec', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.max(4, progress?.percent ?? 0)}%`,
                        height: '100%',
                        borderRadius: 99,
                        background: 'linear-gradient(90deg, #e11d48, #f43f5e)',
                        transition: 'width 0.14s ease-out'
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5, color: '#64748b' }}>
                    <span>
                      {formatBytes(progress?.downloadedBytes || 0)}
                      {progress?.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ''}
                      {progress?.speedBytesPerSec ? ` • ${formatBytes(progress.speedBytesPerSec)}/s` : ''}
                    </span>
                    <button
                      onClick={handleCancelDownload}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#475569',
                        fontWeight: 600,
                        fontSize: 10.5,
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {phase === 'ready' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#059669' }}>Atualização pronta para instalar</div>
                  {errorMsg && <div style={{ fontSize: 11, color: '#be123c' }}>{errorMsg}</div>}
                </div>
              )}

              {phase === 'installing' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#059669', fontSize: 12, fontWeight: 700 }}>
                  <Loader2 size={14} className="cs-spin" />
                  <span>Aplicando atualização...</span>
                </div>
              )}

              {phase === 'error' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#b45309', fontSize: 11.5, fontWeight: 600 }}>
                    <AlertCircle size={13} style={{ flexShrink: 0 }} />
                    <span>{errorMsg || 'Sem conexão com o GitHub'}</span>
                  </div>
                  <button
                    onClick={() => runUpdateCheck(false)}
                    style={{
                      alignSelf: 'flex-start',
                      background: 'none',
                      border: 'none',
                      color: '#e11d48',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      padding: 0
                    }}
                  >
                    Tentar novamente
                  </button>
                </div>
              )}
            </div>

            {/* Quick Resume Recent Scenes (fills middle card space usefully!) */}
            {recentFiles.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.06em', color: '#94a3b8', textTransform: 'uppercase' }}>
                  Continuar projeto
                </div>
                {recentFiles.map((fp) => {
                  const name = (fp.split(/[\\/]/).pop() || fp).replace(/\.(celsketch|nexo|hrm)$/i, '');
                  return (
                    <button
                      key={fp}
                      className="cs-light-btn"
                      disabled={launching || isBusyUpdating}
                      onClick={() => handleLaunchEditor(fp)}
                      title={fp}
                      style={{
                        width: '100%',
                        height: 34,
                        padding: '0 10px',
                        borderRadius: 8,
                        border: '1px solid #e2e8f0',
                        background: '#ffffff',
                        color: '#1e293b',
                        fontSize: 11.5,
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        textAlign: 'left'
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                      <Play size={11} color="#e11d48" style={{ flexShrink: 0 }} />
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: '#64748b', lineHeight: 1.55 }}>
                Estúdio open-source de animação 2D e desenho digital feito para artistas. Atualizações automáticas direto pelo Launcher.
              </div>
            )}
          </div>

          {/* Bottom Actions: Auto-Launch Toggle + Primary Crimson CTA + Quick Utility Buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 11.5,
                color: '#475569',
                fontWeight: 500,
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                checked={autoLaunchPref}
                onChange={(e) => handleToggleAutoLaunch(e.target.checked)}
                style={{ accentColor: '#e11d48', width: 14, height: 14, cursor: 'pointer' }}
              />
              <span>Abrir direto quando atualizado</span>
            </label>

            {/* Primary Signature CTA */}
            {phase === 'available' && updateInfo ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  className="cs-cta"
                  onClick={handleDownloadUpdate}
                  style={{
                    width: '100%',
                    height: 46,
                    borderRadius: 10,
                    border: 'none',
                    background: 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
                    color: '#ffffff',
                    fontSize: 13.5,
                    fontWeight: 800,
                    letterSpacing: '0.02em',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    boxShadow: '0 10px 24px rgba(225, 29, 72, 0.34)'
                  }}
                >
                  <Download size={16} />
                  <span>Atualizar para v{updateInfo.latestVersion}</span>
                </button>
                <button
                  className="cs-light-btn"
                  disabled={launching}
                  onClick={() => handleLaunchEditor(null)}
                  style={{
                    width: '100%',
                    height: 34,
                    borderRadius: 8,
                    border: '1px solid #dde3ec',
                    background: '#ffffff',
                    color: '#475569',
                    fontSize: 11.5,
                    fontWeight: 600
                  }}
                >
                  {editorOpen ? 'Voltar ao Editor' : 'Abrir CelSketch sem atualizar'}
                </button>
              </div>
            ) : phase === 'ready' ? (
              <button
                className="cs-cta"
                onClick={handleInstallNow}
                style={{
                  width: '100%',
                  height: 46,
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
                  color: '#ffffff',
                  fontSize: 13.5,
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  boxShadow: '0 10px 24px rgba(16, 185, 129, 0.32)'
                }}
              >
                <Rocket size={16} />
                <span>Instalar e Reiniciar</span>
              </button>
            ) : (
              <button
                data-launcher-open-btn="true"
                className="cs-cta"
                disabled={launching || isBusyUpdating}
                onClick={() => handleLaunchEditor(null)}
                style={{
                  width: '100%',
                  height: 46,
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
                  color: '#ffffff',
                  fontSize: 14,
                  fontWeight: 800,
                  letterSpacing: '0.02em',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  boxShadow: '0 10px 24px rgba(225, 29, 72, 0.34)'
                }}
              >
                {launching ? <Loader2 size={16} className="cs-spin" /> : <Play size={15} fill="currentColor" />}
                <span>{launching ? 'Abrindo...' : editorOpen ? 'Voltar ao Editor' : 'Abrir CelSketch'}</span>
              </button>
            )}

            {/* Secondary Clean Pill Buttons */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                className="cs-light-btn"
                disabled={launching || isBusyUpdating}
                onClick={handlePickProject}
                style={{
                  height: 36,
                  borderRadius: 8,
                  border: '1px solid #dde3ec',
                  background: '#ffffff',
                  color: '#1e293b',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <FolderOpen size={14} color="#e11d48" />
                <span>Abrir cena</span>
              </button>
              <button
                className="cs-light-btn"
                onClick={() => window.harmonyAPI?.openExternal?.(updateInfo?.htmlUrl || RELEASES_URL)}
                style={{
                  height: 36,
                  borderRadius: 8,
                  border: '1px solid #dde3ec',
                  background: '#ffffff',
                  color: '#1e293b',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <Code2 size={14} color="#475569" />
                <span>GitHub</span>
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT CARD: Floating Dark Glass Patch Notes Card with Vertical Art Strip */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: notesCollapsed ? 'flex-end' : 'center',
            paddingTop: 34,
            paddingBottom: 6
          }}
        >
          <section
            data-launcher-patch-notes="true"
            style={{
              width: '100%',
              height: notesCollapsed ? 62 : '100%',
              maxHeight: 486,
              background: 'rgba(14, 16, 22, 0.90)',
              backdropFilter: 'blur(16px)',
              border: '1px solid rgba(255, 255, 255, 0.11)',
              borderRadius: 15,
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.62)',
              display: 'flex',
              overflow: 'hidden',
              transition: 'height 0.2s ease'
            }}
          >
            {/* Left Vertical Character Art Strip (hidden when collapsed) */}
            {!notesCollapsed && (
              <div
                style={{
                  width: 174,
                  flexShrink: 0,
                  position: 'relative',
                  overflow: 'hidden',
                  borderRight: '1px solid rgba(255,255,255,0.08)'
                }}
              >
                <img
                  src="./launcher-art.jpg"
                  alt="CelSketch Art"
                  draggable={false}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    objectPosition: '54% 20%'
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background:
                      'linear-gradient(90deg, rgba(14,16,22,0) 65%, rgba(14,16,22,0.72) 100%), linear-gradient(180deg, rgba(14,16,22,0) 70%, rgba(14,16,22,0.75) 100%)',
                    pointerEvents: 'none'
                  }}
                />
              </div>
            )}

            {/* Right Editorial Patch Highlights Column */}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                padding: notesCollapsed ? '12px 18px' : '18px 18px 16px 20px'
              }}
            >
              {/* Meta Header + Collapse Pill */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexShrink: 0
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 600 }}>
                    {formatReleaseDate(updateInfo?.publishedAt)}
                  </div>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 700,
                      color: '#f8fafc',
                      marginTop: 2,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    CelSketch v{displayVersion} — Patch Notes
                  </div>
                </div>

                <button
                  onClick={() => setNotesCollapsed((v) => !v)}
                  style={{
                    background: 'rgba(255,255,255,0.07)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    color: '#e2e8f0',
                    borderRadius: 99,
                    height: 26,
                    padding: '0 10px',
                    fontSize: 10.5,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    cursor: 'pointer',
                    flexShrink: 0
                  }}
                >
                  <span>{notesCollapsed ? 'Ver notas' : 'Recolher'}</span>
                  {notesCollapsed ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              </div>

              {!notesCollapsed && (
                <>
                  {/* Bold Condensed Editorial Title */}
                  <div
                    style={{
                      fontSize: 22,
                      fontWeight: 900,
                      letterSpacing: '-0.4px',
                      textTransform: 'uppercase',
                      color: '#ffffff',
                      marginTop: 12,
                      marginBottom: 10,
                      flexShrink: 0
                    }}
                  >
                    Destaques da Versão
                  </div>

                  {/* Scrollable Highlight Cards with Signature Crimson Scrollbar */}
                  <div
                    className="cs-notes-scroll"
                    style={{
                      flex: 1,
                      minHeight: 0,
                      overflowY: 'auto',
                      paddingRight: 8,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10
                    }}
                  >
                    {parsedNotes.intro.length > 0 && (
                      <div style={{ fontSize: 11.5, color: '#cbd5e1', lineHeight: 1.55 }}>
                        {parsedNotes.intro.map((p, i) => (
                          <p key={i} style={{ margin: '0 0 6px' }}>
                            {renderInlineMarkdown(p)}
                          </p>
                        ))}
                      </div>
                    )}

                    {parsedNotes.sections.map((sec, sIdx) => (
                      <div
                        key={sIdx}
                        style={{
                          background: 'rgba(255, 255, 255, 0.045)',
                          border: '1px solid rgba(255, 255, 255, 0.08)',
                          borderRadius: 10,
                          padding: '11px 12px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 6,
                              background:
                                sIdx % 2 === 0 ? 'rgba(225, 29, 72, 0.22)' : 'rgba(56, 189, 248, 0.20)',
                              border: `1px solid ${
                                sIdx % 2 === 0 ? 'rgba(244, 63, 94, 0.45)' : 'rgba(56, 189, 248, 0.4)'
                              }`,
                              color: sIdx % 2 === 0 ? '#fda4af' : '#7dd3fc',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0
                            }}
                          >
                            {sIdx % 2 === 0 ? <Sparkles size={12} /> : <Layers size={12} />}
                          </div>
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#f8fafc', lineHeight: 1.25 }}>
                            {renderInlineMarkdown(sec.title)}
                          </span>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingLeft: 30 }}>
                          {sec.bullets.map((b, bIdx) => (
                            <div
                              key={bIdx}
                              style={{
                                fontSize: 11.5,
                                color: '#b7c2d4',
                                lineHeight: 1.5,
                                display: 'flex',
                                gap: 6
                              }}
                            >
                              <span style={{ color: '#f43f5e', fontWeight: 800 }}>•</span>
                              <span>{renderInlineMarkdown(b)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default LauncherApp;
