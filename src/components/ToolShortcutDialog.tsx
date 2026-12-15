import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { formatShortcutLabel, keyboardEventToCombo, SHORTCUT_DEFINITIONS, type ShortcutActionId } from '../utils/shortcuts';
import { toolShortcutConflict } from './toolShortcutConflict';
import './ToolShortcutDialog.css';

export function ToolShortcutDialog({action,close}:{action:ShortcutActionId;close:()=>void}){
  const definition=SHORTCUT_DEFINITIONS.find(d=>d.id===action)!;
  const current=useHarmonyStore(s=>s.customShortcuts[action]);
  return <ShortcutDialog label={definition.label} current={current} defaultKey={definition.defaultKey}
    close={close} validate={key=>toolShortcutConflict(action,key,useHarmonyStore.getState().customShortcuts)}
    apply={key=>useHarmonyStore.getState().setCustomShortcut(action,key)}/>;
}

export function ShortcutDialog({label,current,defaultKey,close,validate,apply}:{
  label:string;current:string;defaultKey?:string;close:()=>void;
  validate:(key:string)=>string;apply:(key:string)=>void|boolean;
}){
  const ref=useRef<HTMLDialogElement>(null);
  const capture=useRef<HTMLInputElement>(null);
  const [error,setError]=useState('');
  const [candidate,setCandidate]=useState('');
  const conflict=error||(candidate?validate(candidate):'');
  const changed=!!candidate&&candidate!==current;
  const ready=changed&&!conflict;

  function finish(){
    ref.current?.close();
    close();
  }
  function commit(key:string){
    if(apply(key)===false){setError('Não foi possível salvar o atalho.');return}
    finish();
  }
  function save(){
    if(ready&&!validate(candidate))commit(candidate);
  }
  useLayoutEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    capture.current?.focus();
    return ()=>dialog.close();
  },[]);
  useLayoutEffect(()=>{
    function record(e:KeyboardEvent){
      if(!ref.current?.open)return;
      e.stopImmediatePropagation();
      if(e.key==='Tab')return;
      if(e.target instanceof HTMLButtonElement&&(e.key==='Enter'||e.key===' '))return;
      e.preventDefault();
      if(e.isComposing||e.repeat)return;
      if(e.key==='Escape'){finish();return}
      if(e.key==='Enter'){save();return}
      const combo=keyboardEventToCombo(e);
      if(combo){
        setError('');setCandidate(combo);
        capture.current?.focus();
      }
    }
    window.addEventListener('keydown',record,true);
    return ()=>window.removeEventListener('keydown',record,true);
  });

  return createPortal(
    <dialog className="tool-shortcut-dialog no-drag" ref={ref} aria-labelledby="tool-key-title"
      onCancel={e=>{e.preventDefault();finish()}}
      onClick={e=>{if(e.target===ref.current)finish()}}>
      <div>
        <h2 id="tool-key-title"><Keyboard size={18}/> Atribuir atalho</h2>
        <p>{label}<kbd>{formatShortcutLabel(current)||'Sem atalho'}</kbd></p>
        <input ref={capture} readOnly aria-label="Novo atalho" aria-describedby="tool-key-status"
          aria-invalid={!!conflict} placeholder="Pressione uma tecla ou combinação"
          value={formatShortcutLabel(candidate)}/>
        <div id="tool-key-status" role="status" data-error={!!conflict}>
          {conflict||(ready?'Enter para salvar · Esc para cancelar':candidate?'Este já é o atalho atual.':'Use Ctrl, Alt ou Shift para combinar teclas.')}
        </div>
        <footer>
          {defaultKey===undefined?<button disabled={!current} onClick={()=>commit('')}>Remover</button>:
          <button title={'Padrão · '+formatShortcutLabel(defaultKey)}
            onClick={()=>{setCandidate(defaultKey);capture.current?.focus()}}>Padrão</button>}
          <button onClick={finish}>Cancelar</button>
          <button className="save-key" disabled={!ready} onClick={save}>Salvar</button>
        </footer>
      </div>
    </dialog>,document.body);
}
