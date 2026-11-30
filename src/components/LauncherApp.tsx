import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, ExternalLink, FileImage, Film, FolderOpen, Minus, Play, RefreshCw, X } from 'lucide-react';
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
  const [appVersion, setAppVersion] = useState('1.12.0');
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
  const attemptedVersion = useRef<string | null>(null);
  const downloading = useRef(false);
  const installing = useRef(false);
  const recentCards = useMemo(() => loadRecentCards(), []);

  const runUpdateCheck = async (allowAutoLaunch = false) => {
    const api = window.harmonyAPI;
    if (!api?.checkForUpdates) {
      setPhase('up-to-date');
      return;
    }
    setAutoLaunchCountdown(null);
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
    if (downloading.current) return;
    downloading.current = true;
    attemptedVersion.current = updateInfo.latestVersion;
    setPhase('downloading');
    setErrorMsg(null);
    setProgress({
      percent: 0,
      downloadedBytes: 0,
      totalBytes: updateInfo.assetSize || 0,
      speedBytesPerSec: 0,
      stage: 'downloading'
    });

    try {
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
      setPhase('ready');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao baixar atualização.');
      setPhase('error');
    } finally {
      downloading.current = false;
    }
  };

  useEffect(() => {
    if (phase !== 'available' || installMode === 'dev' || launching ||
        !updateInfo?.assetUrl || !updateInfo.assetName || !window.harmonyAPI?.downloadUpdate ||
        attemptedVersion.current === updateInfo.latestVersion) return;
    void handleDownloadUpdate();
  }, [phase, installMode, launching, updateInfo]);

  const handleCancelDownload = async () => {
    await window.harmonyAPI?.cancelDownload?.();
  };

  const handleInstallNow = async (automatic: boolean) => {
    if (installing.current || !downloadedPath || !window.harmonyAPI?.installUpdate) return;
    installing.current = true;
    setPhase('installing');
    setErrorMsg(null);
    try {
      const res = await window.harmonyAPI.installUpdate(downloadedPath, installMode, automatic);
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível aplicar a atualização.');
        setPhase(res.needsSave ? 'ready' : 'error');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao instalar atualização.');
      setPhase('error');
    } finally {
      installing.current = false;
    }
  };

  useEffect(() => {
    const api = window.harmonyAPI;
    if (phase !== 'ready' || !downloadedPath || !api?.getAppInfo || !api.installUpdate) return;
    let active = true;
    let timer: number;
    const installWhenIdle = async () => {
      try {
        const info = await api.getAppInfo!();
        if (!active) return;
        setEditorOpen(info.editorOpen);
        if (info.editorOpen) {
          timer = window.setTimeout(installWhenIdle, 1500);
        } else {
          await handleInstallNow(true);
        }
      } catch {
        if (active) setErrorMsg('Não foi possível verificar se o editor está aberto.');
      }
    };
    void installWhenIdle();
    return () => { active = false; window.clearTimeout(timer); };
  }, [phase, downloadedPath, installMode]);

  const isBusyUpdating = phase === 'downloading' || phase === 'installing';

  const version = updateInfo?.latestVersion || appVersion;
  const status = {
    checking: 'Verificando atualizações…',
    'up-to-date': 'CelSketch está atualizado',
    available: `Versão ${version} disponível`,
    downloading: progress?.stage === 'verifying' ? 'Verificando arquivo…' : 'Baixando atualização…',
    installing: 'Aplicando atualização…',
    ready: editorOpen ? `A versão ${version} será instalada ao fechar o editor` : `Versão ${version} pronta para instalar`,
    error: 'Falha na atualização'
  }[phase];

  return (
    <div data-launcher-shell="true" className="studio-home launcher-home">
      <header className="title-bar drag-region">
        <span>CelSketch Launcher</span>
        <div className="no-drag">
          <button className="win-ctrl-btn" title="Minimizar" onClick={() => window.harmonyAPI?.minimize()}><Minus size={13} /></button>
          <button className="win-ctrl-btn close" title="Fechar" onClick={() => window.harmonyAPI?.close()}><X size={14} /></button>
        </div>
      </header>
      <div className="studio-layout">
        <aside className="studio-sidebar">
          <div className="studio-brand"><img src="./icon.png" alt="" />CelSketch</div>
          <div className="studio-actions">
            <button className="launcher-primary" data-launcher-open-btn="true" disabled={launching || isBusyUpdating}
              onClick={() => handleLaunchEditor(null)}><Play size={15} />
              {launching ? 'Abrindo…' : editorOpen ? 'Voltar ao editor' : 'Abrir CelSketch'}
            </button>
            <button disabled={launching || isBusyUpdating} onClick={handlePickProject}><FolderOpen size={16} />Abrir projeto</button>
          </div>
          <div className="studio-utilities">
            <label className="launcher-pref"><input type="checkbox" checked={autoLaunchPref}
              onChange={e => handleToggleAutoLaunch(e.target.checked)} />Abrir direto quando atualizado</label>
            <button onClick={() => window.harmonyAPI?.openExternal?.(RELEASES_URL)}><ExternalLink size={14} />GitHub</button>
          </div>
        </aside>
        <main className="launcher-workspace">
          <nav aria-label="Seções do launcher">
            <button data-launcher-tab="general" aria-pressed={activeTab === 'general'} onClick={() => setActiveTab('general')}>Início</button>
            <button data-launcher-tab="news" aria-pressed={activeTab === 'news'} onClick={() => setActiveTab('news')}>Novidades</button>
          </nav>
          {activeTab === 'general' ? <>
            <section className="launcher-update" data-launcher-hero="true">
              <div className="launcher-status">
                <div><h2 role="status">{status}</h2><small>Versão instalada · {appVersion}</small></div>
                <button className="icon-btn" title="Verificar atualizações" disabled={isBusyUpdating || phase === 'checking' || phase === 'ready'}
                  onClick={() => runUpdateCheck(false)}><RefreshCw size={15} /></button>
              </div>
              {errorMsg && <p role="alert">{errorMsg}</p>}
              {phase === 'available' && <button className="launcher-update-action" onClick={handleDownloadUpdate}>
                <Download size={14} />Atualizar{updateInfo?.assetSize ? ` · ${formatBytes(updateInfo.assetSize)}` : ''}
              </button>}
              {phase === 'downloading' && <>
                <progress max={100} value={progress?.percent ?? 0} aria-label="Download da atualização" />
                <div className="launcher-transfer">
                  <small>{progress?.percent ?? 0}% · {formatBytes(progress?.downloadedBytes || 0)}
                    {progress?.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ''}
                    {progress?.speedBytesPerSec ? ` · ${formatBytes(progress.speedBytesPerSec)}/s` : ''}</small>
                  <button onClick={handleCancelDownload}>Cancelar</button>
                </div>
              </>}
              {phase === 'ready' && <button className="launcher-update-action" onClick={() => handleInstallNow(false)}>Instalar agora</button>}
            </section>
            <section className="launcher-recents">
              <h2>Projetos recentes</h2>
              {recentCards.length ? <div className="launcher-cards">
                {recentCards.map(card => <button key={card.path} className="studio-card" title={card.path}
                  disabled={launching || isBusyUpdating} onClick={() => handleLaunchEditor(card.path)}>
                  <div className="studio-preview">{card.thumb ? <img src={card.thumb} alt="" /> : <FileImage size={24} />}</div>
                  <div className="studio-caption"><Film size={14} /><div><strong>{card.name}</strong><small>{card.folder}</small></div></div>
                </button>)}
              </div> : <div className="studio-empty"><div className="studio-sheet" aria-hidden="true"><i /><i /><i /></div>
                <p>Abra ou salve uma cena para encontrá-la aqui.</p></div>}
            </section>
          </> : <section className="launcher-news" data-launcher-news="true">
            <h2>{updateInfo?.releaseName || `CelSketch v${version}`}</h2>
            {updateInfo?.publishedAt && <small>Publicado em {formatReleaseDate(updateInfo.publishedAt)}</small>}
            <ReleaseNotesBody notes={updateInfo?.releaseNotes || ''} />
            <button onClick={() => window.harmonyAPI?.openExternal?.(updateInfo?.htmlUrl || RELEASES_URL)}>Ver lançamento no GitHub <ExternalLink size={13} /></button>
          </section>}
          {autoLaunchCountdown !== null && <div className="launcher-transfer">Abrindo em {autoLaunchCountdown}s…
            <button onClick={cancelAutoLaunch}>Cancelar</button></div>}
        </main>
      </div>
    </div>
  );
};

export default LauncherApp;
