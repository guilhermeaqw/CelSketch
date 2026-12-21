import { flushRecording } from './canvas/useTimelapseCapture';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, Download, X } from 'lucide-react';
import type { UpdateCheckResult } from '../types/harmony';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { saveOpenScenes } from '../utils/projectSave';
import './UpdateOffer.css';

// Launcher keeps the eager defaults (it is open briefly and its whole job is
// updating). The editor passes a long interval: the 2026-12-19 log showed 142
// checks in one session (median gap 223 s, 44 right after window focus), each
// a ~0.8 s network round trip in the main process, for a result that almost
// never changes mid-session. Focus/online only re-check once the interval has
// elapsed, hidden windows never check, and the check itself is deferred to
// idle time so it cannot land in the middle of a stroke's frame budget.
export function useUpdatePoll(enabled:boolean, check:()=>void, intervalMs = 5 * 60000, minGapMs = 60000, launcher=false) {
  const latest = useRef(check);
  latest.current = check;
  useEffect(() => {
    if (!enabled) return;
    let last = Date.now();
    let idleId: number | undefined;
    let timeoutId: number | undefined;
    const run = () => { idleId = undefined; timeoutId = undefined; if(!document.hidden && navigator.onLine)latest.current(); };
    const poll = () => {
      if (Date.now() - last < minGapMs || !navigator.onLine || document.hidden) return;
      last = Date.now();
      if (idleId !== undefined || timeoutId !== undefined) return;
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(run, { timeout: 2000 });
      } else {
        timeoutId = window.setTimeout(run, 0);
      }
    };
    const resume=()=>{
      if(launcher)last=0;
      poll();
    };
    if(launcher)document.addEventListener('visibilitychange',poll);
    const timer = window.setInterval(poll, intervalMs);
    window.addEventListener('focus', poll);
    window.addEventListener('online', resume);
    return () => {
      clearInterval(timer);
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      window.removeEventListener('focus', poll);
      window.removeEventListener('online', resume);
      if(launcher)document.removeEventListener('visibilitychange',poll);
    };
  }, [enabled, intervalMs, minGapMs, launcher]);
}

export function UpdateOffer({version, accept, later, discard, error='', busy=false}:{
  version:string;accept:()=>void;later:()=>void;discard?:()=>void;error?:string;busy?:boolean;
}) {
  return <aside className="cs-offer" role="region" aria-label="Atualização disponível">
    <button data-update-later title="Ignorar atualização" aria-label="Ignorar atualização" disabled={busy} onClick={later}><X size={15}/></button>
    <strong role="status"><Download size={15}/>CelSketch {version} disponível</strong>
    <p>{discard?'Há alterações em aberto. Salvar antes de atualizar?':'O CelSketch reiniciará após a instalação.'}</p>
    {error && <p role="alert">{error}</p>}
    <div>
    {discard && <button data-update-discard disabled={busy} onClick={discard}>Não salvar e atualizar</button>}
    <button data-update-accept disabled={busy} onClick={accept}>{busy?'Aguarde…':discard?'Salvar e atualizar':'Atualizar'}</button>
    </div>
  </aside>;
}

function DiscardUpdateDialog({version, cancel, confirm}:{
  version:string; cancel:()=>void; confirm:()=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const safeAction = useRef<HTMLButtonElement>(null);

  useLayoutEffect(()=>{
    const modal = dialog.current!;
    modal.showModal();
    safeAction.current?.focus();
    return ()=>modal.close();
  },[]);

  return <dialog ref={dialog} className="cs-save-update cs-discard-update"
    aria-labelledby="cs-discard-title" aria-describedby="cs-discard-description"
    onKeyDown={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();cancel()}}>
    <div className="cs-discard-heading">
      <AlertTriangle size={20} aria-hidden="true"/>
      <h2 id="cs-discard-title">Descartar alterações e atualizar?</h2>
    </div>
    <p id="cs-discard-description">
      Ao atualizar para o CelSketch {version}, você perderá as alterações não salvas
      de <strong>todos os projetos abertos</strong>. Essa ação não pode ser desfeita.
    </p>
    <div className="cs-discard-actions">
      <button type="button" ref={safeAction} onClick={cancel}>Cancelar</button>
      <button type="button" data-confirm-discard onClick={()=>{
        dialog.current?.close();
        confirm();
      }}>Descartar e atualizar</button>
    </div>
  </dialog>;
}

export function EditorUpdateOffer() {
  const [offer,setOffer] = useState<UpdateCheckResult>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const dismissed = useRef('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const api=window.harmonyAPI;
    let active=true;
    const receive=(info:UpdateCheckResult|null)=>{
      if(active && info?.updateAvailable && info.installMode!=='dev' && (info.reviewUpdate || info.latestVersion!==dismissed.current)) setOffer(info);
    };
    const off=api?.onUpdateStatusChanged?.(receive);
    api?.getLastUpdateCheck?.().then(info=>{
      if(info?.updateAvailable)receive(info);
      else if(active)void api.checkForUpdates?.().then(receive).catch(()=>{});
    }).catch(()=>{});
    return ()=>{active=false;off?.()};
  },[]);
  // Editor: check on open (above), then at most every 15 min, focus included.
  useUpdatePoll(!busy,()=>{void window.harmonyAPI?.checkForUpdates?.().catch(()=>{})}, 15 * 60000, 15 * 60000);
  const dirty = useHarmonyStore(s=>s.isDirty || s.openScenes.some(scene=>scene.id!==s.activeSceneId && scene.isDirty));
  const [discarding,setDiscarding] = useState(false);
  const [discardVersion,setDiscardVersion] = useState<string|null>(null);
  useEffect(()=>{
    if(!dirty || discardVersion!==offer?.latestVersion) setDiscardVersion(null);
  },[dirty,discardVersion,offer?.latestVersion]);
  if(!offer)return null;
  async function accept(discard=false){
    const api=window.harmonyAPI;
    if(busy||!offer||!api?.openLauncher||!api.confirmClose)return;
    setDiscarding(discard);
    setBusy(true);
    setError('');
    try {
      const originalId = useHarmonyStore.getState().activeSceneId;
      dialog.current?.showModal();
      if(!discard && !await saveOpenScenes()){setError('Atualização pausada. Confira os projetos e tente novamente.');return;}
      await flushRecording();
      const result=await api.openLauncher(offer.latestVersion);
      const state=useHarmonyStore.getState();
      if(!result.ok || (!discard && (state.isDirty || state.openScenes.some(s=>s.id!==state.activeSceneId&&s.isDirty)))){
        throw Error('O editor continua aberto. Confira as alterações antes de atualizar.');
      }
      const file = state.activeSceneId === originalId ? state.projectPath :
        state.openScenes.find(scene => scene.id === originalId)?.path;
      await api.confirmClose(discard, discard ? undefined : file ?? undefined);
    }catch(e){
      setError(e instanceof Error?e.message:'Não foi possível salvar os projetos.');
    }finally{
      dialog.current?.close();
      setBusy(false);
    }
  }
  return <>
    <UpdateOffer version={offer.latestVersion} discard={dirty?()=>setDiscardVersion(offer.latestVersion):undefined} busy={busy} error={error} accept={()=>accept()}
      later={()=>{dismissed.current=offer.latestVersion;setOffer(undefined);setError('')}}/>
    {dirty && !busy && discardVersion===offer.latestVersion &&
      <DiscardUpdateDialog version={offer.latestVersion}
        cancel={()=>setDiscardVersion(null)}
        confirm={()=>{setDiscardVersion(null);void accept(true)}}/>}
    <dialog ref={dialog} className="cs-save-update" onKeyDown={e=>e.stopPropagation()} onCancel={e=>e.preventDefault()}>{discarding || !dirty?'Preparando atualização…':'Salvando projetos…'}</dialog>
  </>;
}
