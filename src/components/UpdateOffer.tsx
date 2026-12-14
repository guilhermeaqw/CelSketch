import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { UpdateCheckResult } from '../types/harmony';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { saveOpenScenes } from '../utils/projectSave';
import './UpdateOffer.css';

export function useUpdatePoll(enabled:boolean, check:()=>void) {
  const latest = useRef(check);
  latest.current = check;
  useEffect(() => {
    if (!enabled) return;
    let last = Date.now();
    const poll = () => {
      if (Date.now() - last < 60000 || !navigator.onLine) return;
      last = Date.now();
      latest.current();
    };
    const timer = window.setInterval(poll, 5 * 60000);
    window.addEventListener('focus', poll);
    window.addEventListener('online', poll);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', poll);
      window.removeEventListener('online', poll);
    };
  }, [enabled]);
}

export function UpdateOffer({version, accept, later, editor=false, error='', busy=false}:{
  version:string;accept:()=>void;later:()=>void;editor?:boolean;error?:string;busy?:boolean;
}) {
  return <aside className="cs-offer" role="region" aria-label="Atualização disponível">
    <strong role="status"><Download size={15}/>CelSketch {version} disponível</strong>
    <p>{editor?'Os projetos com alterações serão salvos antes de fechar o editor.':'O CelSketch reiniciará após a instalação.'}</p>
    {error && <p role="alert">{error}</p>}
    <div><button data-update-later disabled={busy} onClick={later}>Agora não</button>
    <button data-update-accept disabled={busy} onClick={accept}>{busy?'Salvando…':editor?'Salvar e atualizar':'Atualizar'}</button></div>
  </aside>;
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
  useUpdatePoll(!busy,()=>{void window.harmonyAPI?.checkForUpdates?.().catch(()=>{})});
  if(!offer)return null;
  async function accept(){
    const api=window.harmonyAPI;
    if(busy||!offer||!api?.openLauncher||!api.confirmClose)return;
    setBusy(true);
    setError('');
    try {
      dialog.current?.showModal();
      if(!await saveOpenScenes()){setError('Atualização pausada. Confira os projetos e tente novamente.');return;}
      const result=await api.openLauncher(offer.latestVersion);
      const state=useHarmonyStore.getState();
      if(!result.ok || state.isDirty || state.openScenes.some(s=>s.id!==state.activeSceneId&&s.isDirty)){
        throw Error('O editor continua aberto. Confira as alterações antes de atualizar.');
      }
      await api.confirmClose(false);
    }catch(e){
      setError(e instanceof Error?e.message:'Não foi possível salvar os projetos.');
    }finally{
      dialog.current?.close();
      setBusy(false);
    }
  }
  return <>
    <UpdateOffer version={offer.latestVersion} editor busy={busy} error={error} accept={accept}
      later={()=>{dismissed.current=offer.latestVersion;setOffer(undefined);setError('')}}/>
    <dialog ref={dialog} className="cs-save-update" onCancel={e=>e.preventDefault()}>Salvando projetos…</dialog>
  </>;
}
