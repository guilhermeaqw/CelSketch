import { UpdateOffer } from './UpdateOffer';
import { RELEASES_URL, useLauncherUpdates } from './useLauncherUpdates';
import { LauncherUpdateOverlay, UpdateNotice } from './LauncherUpdateOverlay';
import type { LibraryAction } from '../../electron/libraryAction';
import { LazyNewProjectModal } from '../LazyNewProjectModal';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { WelcomeScreen } from './WelcomeScreen';
import { StudioNav } from './StudioNav';
import { House, Newspaper, Check, Heart } from 'lucide-react';
import React, { lazy, Suspense, useState } from 'react';
import { Download, ExternalLink, RefreshCw } from 'lucide-react';
import { ReleaseNotesBody } from './ReleaseNotesBody';

const ActivityPanel = lazy(() => import('./ActivityPanel').then(m => ({ default: m.ActivityPanel })));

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

export const LauncherApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'general' | 'news' | 'support'>('general');
  const [destination,setDestination]=useState<{id:string;name:string}>();
  const [launching, setLaunching] = useState(false);
  const {
    appVersion, installMode, editorOpen, phase, updateInfo, progress, errorMsg,
    notice, setNotice, dismissed, setDismissed, autoUpdate, changeAutoUpdate,
    canDownload, automaticDownload, isBusyUpdating, runUpdateCheck, invalidateCheck,
    handleDownloadUpdate, handleCancelDownload, handleInstallNow
  } = useLauncherUpdates(launching);

  const handleLaunchEditor = async (projectPath?: string | null, action?: LibraryAction) => {
    if (launching) return;
    invalidateCheck();
    setLaunching(true);
    try {
      await window.harmonyAPI?.launchEditor?.({ projectPath: projectPath || null, action });
    } catch {
      setLaunching(false);
    }
  };

  const handlePickProject = async () => {
    const res = await window.harmonyAPI?.pickProjectFile?.();
    if (res && !res.canceled && res.filePath) {
      await handleLaunchEditor(res.filePath);
    }
  };

  const version = updateInfo?.latestVersion || appVersion;
  const status = {
    checking: 'Verificando atualizações…',
    'up-to-date': 'Atualizado',
    available: `Versão ${version} disponível`,
    downloading: progress?.stage === 'verifying' ? 'Verificando arquivo…' : 'Baixando atualização…',
    installing: 'Aplicando atualização…',
    ready: editorOpen ? `A versão ${version} será instalada ao fechar o editor` : `Versão ${version} pronta para instalar`,
    error: 'Falha na atualização'
  }[phase];

  return <>
    {phase==='available' && canDownload && !automaticDownload && !updateInfo?.approvedByEditor && !launching && dismissed!==version && installMode!=='dev' &&
      <UpdateOffer version={version} accept={()=>handleDownloadUpdate()} later={()=>setDismissed(version)}/>}
    <WelcomeScreen host={{
    openFile: path => handleLaunchEditor(path),
    pickFile: handlePickProject,
    create: (action,folder) => {
      if(action!=='new')return handleLaunchEditor(null,action);
      setDestination(folder);
      useHarmonyStore.getState().setNewProjectModalOpen(true);
    },
    busy: launching || isBusyUpdating,
    activity: (
      <Suspense fallback={null}><ActivityPanel /></Suspense>
    ),
    showNews: activeTab === 'news' || activeTab === 'support',
    news: activeTab === 'support' ? (
      <section className="launcher-news" aria-labelledby="launcher-support-title" style={{ maxWidth: '58ch', lineHeight: 1.6 }}>
        <h2 id="launcher-support-title">Apoie o CelSketch</h2>
        <p>Que bom ter você desenhando com a gente! ♡</p>
        <p>Ao comprar um dos nossos cursos, você vai ajudar a financiar o desenvolvimento do CelSketch,
          das próximas atualizações às grandes melhorias que a gente sonha em trazer pra sua mesa de desenho.</p>
        <p>Assim que os cursos estiverem disponíveis, os links vão aparecer aqui.</p>
      </section>
    ) : (<section className="launcher-news" data-launcher-news="true">
            <h2>{updateInfo?.releaseName || `CelSketch v${version}`}</h2>
            {updateInfo?.publishedAt && <small>Publicado em {formatReleaseDate(updateInfo.publishedAt)}</small>}
            <ReleaseNotesBody notes={updateInfo?.releaseNotes || ''} />
            <button onClick={() => window.harmonyAPI?.openExternal?.(updateInfo?.htmlUrl || RELEASES_URL)}>Ver lançamento no GitHub <ExternalLink size={13} /></button>
          </section>),
    preferences: (<label className="launcher-pref">
        <input
          type="checkbox"
          data-auto-update
          checked={autoUpdate}
          onChange={e => changeAutoUpdate(e.target.checked)}
        />Atualizar automaticamente
      </label>),
    controls: <>
      <StudioNav launcher label="Seções do launcher" value={activeTab} onChange={tab=>setActiveTab(tab)} choices={[
        {id:'general',label:'Biblioteca',icon:House},{id:'news',label:'Novidades',icon:Newspaper},
        {id:'support',label:'Apoie',icon:Heart}
      ]}/>
      {editorOpen && <button className="library-return" disabled={launching || isBusyUpdating} onClick={()=>handleLaunchEditor(null)}>Voltar ao editor</button>}
    </>,
    status: <footer className="library-status" data-compact={phase === 'up-to-date' && !errorMsg}>
            <section className="launcher-update" data-launcher-hero="true">
              <div className="launcher-status">
                <div>{phase === 'up-to-date' ?
                  <span className="version-ok" role="status"><Check size={14} aria-hidden />Atualizado · v{appVersion}</span>
                  : <><h2 role="status">{status}</h2><small>Versão instalada · {appVersion}</small></>}</div>
                <button className="icon-btn" title="Verificar atualizações" disabled={isBusyUpdating || phase === 'checking' || phase === 'ready'}
                  onClick={runUpdateCheck}><RefreshCw size={15} /></button>
              </div>
              {errorMsg && <p role="alert">{errorMsg}</p>}
              {phase === 'available' && !canDownload && <>
                <p>Atualização automática indisponível. É necessário um arquivo com SHA-256 confirmado.</p>
                <button className="launcher-update-action" onClick={()=>handleDownloadUpdate()}>Ver lançamento no GitHub <ExternalLink size={14} /></button>
              </>}
              {phase === 'available' && canDownload && <button className="launcher-update-action" onClick={()=>handleDownloadUpdate()}>
                <Download size={14} />Atualizar{updateInfo?.assetSize ? ` · ${formatBytes(updateInfo.assetSize)}` : ''}
              </button>}

              {phase === 'ready' && !editorOpen && <button className="launcher-update-action" onClick={() => handleInstallNow(false)}>Instalar agora</button>}
            </section>

    </footer>
  }}/>
    <LazyNewProjectModal folder={destination} onCreate={settings => handleLaunchEditor(null, settings)} />
    {notice && <UpdateNotice message={notice} onClose={() => setNotice('')} />}
    {(phase === 'downloading' || phase === 'installing' || (phase === 'ready' && !editorOpen && !errorMsg)) &&
      <LauncherUpdateOverlay phase={phase} from={appVersion} to={version} progress={progress} onCancel={handleCancelDownload} />}
  </>;
};
export default LauncherApp;
