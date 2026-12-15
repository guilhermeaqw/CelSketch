import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { formatShortcutLabel, keyboardEventToCombo, SHORTCUT_DEFINITIONS, type ShortcutActionId } from '../utils/shortcuts';
import { toolShortcutConflict } from './toolShortcutConflict';
import './ToolShortcutDialog.css';

export function ToolShortcutDialog({action,close}:{action:ShortcutActionId;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const capture=useRef<HTMLInputElement>(null);
  const map=useHarmonyStore(s=>s.customShortcuts);
  const definition=SHORTCUT_DEFINITIONS.find(d=>d.id===action)!;
  const [candidate,setCandidate]=useState('');
  const conflict=candidate?toolShortcutConflict(action,candidate,map):'';
  const changed=!!candidate&&candidate!==map[action];
  const ready=changed&&!conflict;

  function finish(){
    ref.current?.close();
    close();
  }
  function save(){
    const state=useHarmonyStore.getState();
    if(!ready||toolShortcutConflict(action,candidate,state.customShortcuts))return;
    state.setCustomShortcut(action,candidate);
    finish();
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
        setCandidate(combo);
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
        <p>{definition.label}<kbd>{formatShortcutLabel(map[action])||'Sem atalho'}</kbd></p>
        <input ref={capture} readOnly aria-label="Novo atalho" aria-describedby="tool-key-status"
          aria-invalid={!!conflict} placeholder="Pressione uma tecla ou combinação"
          value={formatShortcutLabel(candidate)}/>
        <div id="tool-key-status" role="status" data-error={!!conflict}>
          {conflict||(ready?'Enter para salvar · Esc para cancelar':candidate?'Este já é o atalho atual.':'Use Ctrl, Alt ou Shift para combinar teclas.')}
        </div>
        <footer>
          <button title={'Padrão · '+formatShortcutLabel(definition.defaultKey)}
            onClick={()=>{setCandidate(definition.defaultKey);capture.current?.focus()}}>Padrão</button>
          <button onClick={finish}>Cancelar</button>
          <button className="save-key" disabled={!ready} onClick={save}>Salvar</button>
        </footer>
      </div>
    </dialog>,document.body);
}
