import { UpdateOffer, useUpdatePoll } from './UpdateOffer';
import { LauncherUpdateOverlay, UpdateNotice } from './LauncherUpdateOverlay';
import { ActivityPanel } from './ActivityPanel';
import type { LibraryAction } from '../../electron/libraryAction';
import { NewProjectModal } from './NewProjectModal';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { WelcomeScreen } from './WelcomeScreen';
import { StudioNav } from './StudioNav';
import { House, Newspaper, ChartColumn } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, ExternalLink, FileImage, Film, FolderOpen, Minus, Play, RefreshCw, X } from 'lucide-react';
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

const pendingKey = 'celsketch.update.pending';
function markPending(version?: string) {
  try {
    if (version) localStorage.setItem(pendingKey, version);
    else localStorage.removeItem(pendingKey);
  } catch { /* Storage is optional for the restart notice. */ }
}

export const LauncherApp: React.FC = () => {
  const [appVersion, setAppVersion] = useState('1.26.2');
  const [installMode, setInstallMode] = useState<InstallMode>('installed');
  const [editorOpen, setEditorOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<'general' | 'news' | 'activity'>('general');
  const [dismissed,setDismissed]=useState('');
  const [phase, setPhase] = useState<UpdaterPhase>('checking');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  const [autoUpdate, setAutoUpdate] = useState(false);
  const [autoLaunchPref, setAutoLaunchPref] = useState(false);
  const [autoLaunchCountdown, setAutoLaunchCountdown] = useState<number | null>(null);
  const autoLaunchCancelledRef = useRef(false);
  const attemptedVersion = useRef<string | null>(null);
  const downloading = useRef(false);
  const [notice, setNotice] = useState('');
  const visibleSince = useRef(0);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const installing = useRef(false);


  const checkId=useRef(0);
  useUpdatePoll(!launching && (phase==='up-to-date'||phase==='error'||phase==='available'),async()=>{
    const api=window.harmonyAPI;
    if(!api?.checkForUpdates || downloading.current || installing.current)return;
    try{
      const id=++checkId.current;
      const result=await api.checkForUpdates();
      if(id!==checkId.current)return;
      if(result.error || downloading.current || installing.current || attemptedVersion.current===result.latestVersion)return;
      setUpdateInfo(result);
      if(result.updateAvailable)setAutoLaunchCountdown(null);
      setPhase(result.updateAvailable?'available':'up-to-date');
    }catch{ /* Keep background network failures silent. */ }
  });

  const runUpdateCheck = async (allowAutoLaunch = false) => {
    const id=++checkId.current;
    setDismissed('');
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
      if(id!==checkId.current)return;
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
        try {
          if (localStorage.getItem(pendingKey) === info.version) {
            setNotice('CelSketch atualizado para a versão ' + info.version);
          }
          markPending();
        } catch { /* Keep startup independent of storage access. */ }
        setInstallMode(info.installMode);
        setEditorOpen(info.editorOpen);
      }
      if (api?.getLauncherPrefs) {
        const prefs = await api.getLauncherPrefs();
        if (!active) return;
        setAutoUpdate(Boolean(prefs?.autoUpdate));
        setAutoLaunchPref(Boolean(prefs?.autoLaunchIfUpToDate));
      }
      if (active) runUpdateCheck(true);
    })();

    const unsubStatus = api?.onUpdateStatusChanged?.(result=>{
      if(active && result.approvedByEditor && !downloading.current && !installing.current){
        checkId.current++;
        attemptedVersion.current=null;
        setUpdateInfo(result);
        setPhase('available');
      }
    });
    const unsubProgress = api?.onUpdateProgress?.((p) => {
      if (active) setProgress(p);
    });
    return () => {
      active = false;
      unsubStatus?.();
      unsubProgress?.();
    };
  }, []);

  useEffect(() => {
    if (autoLaunchCountdown === null) return;
    if (autoLaunchCountdown <= 0) {
      setAutoLaunchCountdown(null);
      useHarmonyStore.getState().setNewProjectModalOpen(true);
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

  const handleLaunchEditor = async (projectPath?: string | null, action?: LibraryAction) => {
    if (launching) return;
    cancelAutoLaunch();
    checkId.current++;
    setLaunching(true);
    try {
      await window.harmonyAPI?.launchEditor?.({ projectPath: projectPath || null, action });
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

  const handleDownloadUpdate = async (automatic=false) => {
    cancelAutoLaunch();
    if (!updateInfo?.assetUrl || !updateInfo.assetName || !window.harmonyAPI?.downloadUpdate) {
      window.harmonyAPI?.openExternal(updateInfo?.htmlUrl || RELEASES_URL);
      return;
    }
    if (downloading.current) return;
    if (!automatic && !updateInfo.approvedByEditor && (await window.harmonyAPI.getAppInfo?.())?.editorOpen) {
      await window.harmonyAPI.launchEditor?.({reviewUpdate:true});
      return;
    }
    if (downloading.current) return;
    checkId.current++;
    downloading.current = true;
    setDismissed(updateInfo.latestVersion);
    attemptedVersion.current = updateInfo.latestVersion;
    visibleSince.current = performance.now();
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

  const automaticDownload = Boolean(autoUpdate && updateInfo?.assetUrl && updateInfo.assetName && window.harmonyAPI?.downloadUpdate);
  useEffect(() => {
    if ((!automaticDownload && !updateInfo?.approvedByEditor) || phase !== 'available' || installMode === 'dev' || launching ||
        !updateInfo?.assetUrl || !updateInfo.assetName || !window.harmonyAPI?.downloadUpdate ||
        attemptedVersion.current === updateInfo.latestVersion) return;
    void handleDownloadUpdate(automaticDownload);
  }, [phase, installMode, launching, updateInfo, automaticDownload]);

  const handleCancelDownload = async () => {
    await window.harmonyAPI?.cancelDownload?.();
  };

  const handleInstallNow = async (automatic: boolean) => {
    if (installing.current || !downloadedPath || !window.harmonyAPI?.installUpdate) return;
    installing.current = true;
    setPhase('installing');
    setErrorMsg(null);
    try {
      markPending(updateInfo?.latestVersion);
      const res = await window.harmonyAPI.installUpdate(downloadedPath, installMode, automatic);
      if (!res.ok) {
        markPending();
        setErrorMsg(res.error || 'Não foi possível aplicar a atualização.');
        setPhase(res.needsSave ? 'ready' : 'error');
      }
    } catch (err) {
      markPending();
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
          visibleSince.current = 0;
          timer = window.setTimeout(installWhenIdle, 1500);
        } else if (!visibleSince.current) {
          visibleSince.current = performance.now();
          timer = window.setTimeout(installWhenIdle, 2200);
        } else if (performance.now() - visibleSince.current < 2200) {
          timer = window.setTimeout(installWhenIdle, Math.ceil(2200 - (performance.now() - visibleSince.current)));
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

  return <>
    {phase==='available' && !automaticDownload && !updateInfo?.approvedByEditor && !launching && dismissed!==version && installMode!=='dev' &&
      <UpdateOffer version={version} accept={()=>handleDownloadUpdate()} later={()=>setDismissed(version)}/>}
    <WelcomeScreen host={{
    interact: cancelAutoLaunch,
    openFile: path => handleLaunchEditor(path),
    pickFile: handlePickProject,
    create: action => action === 'new' ? useHarmonyStore.getState().setNewProjectModalOpen(true) : handleLaunchEditor(null,action),
    busy: launching || isBusyUpdating,
    activity: activeTab === 'activity' ? <ActivityPanel/> : null,
    showNews: activeTab === 'news',
    news: (<section className="launcher-news" data-launcher-news="true">
            <h2>{updateInfo?.releaseName || `CelSketch v${version}`}</h2>
            {updateInfo?.publishedAt && <small>Publicado em {formatReleaseDate(updateInfo.publishedAt)}</small>}
            <ReleaseNotesBody notes={updateInfo?.releaseNotes || ''} />
            <button onClick={() => window.harmonyAPI?.openExternal?.(updateInfo?.htmlUrl || RELEASES_URL)}>Ver lançamento no GitHub <ExternalLink size={13} /></button>
          </section>),
    controls: <>
      <StudioNav launcher label="Seções do launcher" value={activeTab} onChange={tab=>{cancelAutoLaunch();setActiveTab(tab);}} choices={[
        {id:'activity',label:'Atividade',icon:ChartColumn},{id:'general',label:'Biblioteca',icon:House},{id:'news',label:'Novidades',icon:Newspaper}
      ]}/>
      {editorOpen && <button className="library-return" disabled={launching || isBusyUpdating} onClick={()=>handleLaunchEditor(null)}>Voltar ao editor</button>}
    </>,
    status: <footer className="library-status">            <section className="launcher-update" data-launcher-hero="true">
              <div className="launcher-status">
                <div><h2 role="status">{status}</h2><small>Versão instalada · {appVersion}</small></div>
                <button className="icon-btn" title="Verificar atualizações" disabled={isBusyUpdating || phase === 'checking' || phase === 'ready'}
                  onClick={() => runUpdateCheck(false)}><RefreshCw size={15} /></button>
              </div>
              {errorMsg && <p role="alert">{errorMsg}</p>}
              {phase === 'available' && <button className="launcher-update-action" onClick={()=>handleDownloadUpdate()}>
                <Download size={14} />Atualizar{updateInfo?.assetSize ? ` · ${formatBytes(updateInfo.assetSize)}` : ''}
              </button>}

              {phase === 'ready' && !editorOpen && <button className="launcher-update-action" onClick={() => handleInstallNow(false)}>Instalar agora</button>}
            </section>
{autoLaunchCountdown !== null && <div className="launcher-transfer">Abrindo em {autoLaunchCountdown}s…
            <button onClick={cancelAutoLaunch}>Cancelar</button></div>}
      <label className="launcher-pref"><input type="checkbox" data-auto-update checked={autoUpdate} onChange={async e => {
        const enabled = e.target.checked;
        const prefs = await window.harmonyAPI?.setLauncherPrefs?.({autoUpdate: enabled});
        if(enabled)attemptedVersion.current=null;
        setAutoUpdate(Boolean(prefs?.autoUpdate));
      }}/>Atualizar automaticamente</label>
      <label className="launcher-pref"><input type="checkbox" checked={autoLaunchPref} onChange={e=>handleToggleAutoLaunch(e.target.checked)}/>Abrir editor ao iniciar</label>
    </footer>
  }}/><NewProjectModal onCreate={settings => handleLaunchEditor(null, settings)} />
    {notice && <UpdateNotice message={notice} onClose={() => setNotice('')} />}
    {(phase === 'downloading' || phase === 'installing' || (phase === 'ready' && !editorOpen && !errorMsg)) &&
      <LauncherUpdateOverlay phase={phase} from={appVersion} to={version} progress={progress} onCancel={handleCancelDownload} />}
  </>;
};
export default LauncherApp;
