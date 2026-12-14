import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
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
  const dirty = useHarmonyStore(s=>s.isDirty || s.openScenes.some(scene=>scene.id!==s.activeSceneId && scene.isDirty));
  const [discarding,setDiscarding] = useState(false);
  if(!offer)return null;
  async function accept(discard=false){
    const api=window.harmonyAPI;
    if(busy||!offer||!api?.openLauncher||!api.confirmClose)return;
    if(discard && !window.confirm('Descartar as alterações não salvas de todos os projetos abertos e atualizar? Esta ação não pode ser desfeita.')) return;
    setDiscarding(discard);
    setBusy(true);
    setError('');
    try {
      dialog.current?.showModal();
      if(!discard && !await saveOpenScenes()){setError('Atualização pausada. Confira os projetos e tente novamente.');return;}
      const result=await api.openLauncher(offer.latestVersion);
      const state=useHarmonyStore.getState();
      if(!result.ok || (!discard && (state.isDirty || state.openScenes.some(s=>s.id!==state.activeSceneId&&s.isDirty)))){
        throw Error('O editor continua aberto. Confira as alterações antes de atualizar.');
      }
      await api.confirmClose(discard);
    }catch(e){
      setError(e instanceof Error?e.message:'Não foi possível salvar os projetos.');
    }finally{
      dialog.current?.close();
      setBusy(false);
    }
  }
  return <>
    <UpdateOffer version={offer.latestVersion} discard={dirty?()=>accept(true):undefined} busy={busy} error={error} accept={()=>accept()}
      later={()=>{dismissed.current=offer.latestVersion;setOffer(undefined);setError('')}}/>
    <dialog ref={dialog} className="cs-save-update" onCancel={e=>e.preventDefault()}>{discarding || !dirty?'Preparando atualização…':'Salvando projetos…'}</dialog>
  </>;
}
