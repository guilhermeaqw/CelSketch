import { useEffect, useRef, useState } from 'react';
import { useUpdatePoll } from './UpdateOffer';
import { hasVerifiedSource, verifiedDownloadPath } from './launcherUpdateIntegrity';
import type { InstallMode, UpdateCheckResult, UpdateDownloadProgress } from '../types/harmony';
import { pendingKey, markPending } from './ReleaseNotesBody';

export const RELEASES_URL = 'https://github.com/guilhermeaqw/CelSketch/releases/latest';

type UpdaterPhase =
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';

export function useLauncherUpdates(launching: boolean) {
  const [appVersion, setAppVersion] = useState('1.26.2');
  const [installMode, setInstallMode] = useState<InstallMode>('installed');
  const [editorOpen, setEditorOpen] = useState(false);

  const [dismissed,setDismissed]=useState('');
  const [phase, setPhase] = useState<UpdaterPhase>('checking');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [autoUpdate, setAutoUpdate] = useState(false);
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
      setErrorMsg(null);
      setUpdateInfo(result);
      setPhase(result.updateAvailable?'available':'up-to-date');
    }catch{ /* Keep background network failures silent. */ }
  },60000,15000,true);

  const runUpdateCheck = async () => {
    const id=++checkId.current;
    setDismissed('');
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
      if(id!==checkId.current)return;
      setUpdateInfo(res);
      setAppVersion(res.currentVersion || appVersion);
      setInstallMode(res.installMode || installMode);

      if (res.error) {
        setErrorMsg(res.error);
        setPhase('error');
        return;
      }

      setPhase(res.updateAvailable ? 'available' : 'up-to-date');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível verificar atualizações.');
      setPhase('error');
    }
  };

  useEffect(() => {
    let active = true;
    const api = window.harmonyAPI;

    // Start independently of preference and app-info IPC.
    void runUpdateCheck();
    void Promise.resolve().then(()=>api?.getAppInfo?.()).then(info=>{
      if(info){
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
    }).catch(()=>{});
    void Promise.resolve().then(()=>api?.getLauncherPrefs?.()).then(prefs=>{
      if(prefs){
        if (!active) return;
        setAutoUpdate(Boolean(prefs?.autoUpdate));
      }
    }).catch(()=>{});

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

  const canDownload = hasVerifiedSource(updateInfo) && Boolean(window.harmonyAPI?.downloadUpdate);
  const handleDownloadUpdate = async (automatic=false) => {
    if (!canDownload || !updateInfo?.assetUrl || !updateInfo.assetName || !window.harmonyAPI?.downloadUpdate) {
      if (!automatic) window.harmonyAPI?.openExternal(RELEASES_URL);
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
    setDownloadedPath(null);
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
      const verifiedPath = verifiedDownloadPath(res);
      if (!verifiedPath) {
        setErrorMsg(res.error || 'Não foi possível confirmar o SHA-256 da atualização. Instalação bloqueada.');
        setPhase('error');
        return;
      }
      setDownloadedPath(verifiedPath);
      setPhase('ready');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao baixar atualização.');
      setPhase('error');
    } finally {
      downloading.current = false;
    }
  };

  const automaticDownload = autoUpdate && canDownload;
  useEffect(() => {
    if ((!automaticDownload && !updateInfo?.approvedByEditor) || phase !== 'available' || installMode === 'dev' || launching ||
        !canDownload || !updateInfo ||
        attemptedVersion.current === updateInfo.latestVersion) return;
    void handleDownloadUpdate(automaticDownload);
  }, [phase, installMode, launching, updateInfo, automaticDownload, canDownload]);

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

  const changeAutoUpdate = async (enabled: boolean) => {
    const prefs = await window.harmonyAPI?.setLauncherPrefs?.({ autoUpdate: enabled });
    if (enabled) attemptedVersion.current = null;
    setAutoUpdate(Boolean(prefs?.autoUpdate));
  };

  function invalidateCheck() {
    checkId.current++;
  }

  return {
    appVersion, installMode, editorOpen, phase, updateInfo, progress, errorMsg,
    notice, setNotice, dismissed, setDismissed, autoUpdate, changeAutoUpdate,
    canDownload, automaticDownload, isBusyUpdating, runUpdateCheck, invalidateCheck,
    handleDownloadUpdate, handleCancelDownload, handleInstallNow
  };
}
