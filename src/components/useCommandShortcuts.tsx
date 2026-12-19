import { useLayoutEffect, useState, type MouseEvent } from 'react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { hasAnyBlockingModal } from '../store/storeHelpers';
import { isTextEditingTarget } from '../utils/appUtils';
import { SHORTCUT_DEFINITIONS, formatShortcutLabel, keyboardEventToCombo, type ShortcutActionId } from '../utils/shortcuts';
import { commandOwner, saveCommandKey, useCommandKeys } from './commandKeys';
import { ShortcutDialog, ToolShortcutDialog } from './ToolShortcutDialog';
import { shapeKeys, toolShortcutConflict } from './toolShortcutConflict';

type Command={label:string;run:()=>void;disabled:boolean;action?:ShortcutActionId};
const shapeByKey = new Map<string, keyof typeof shapeKeys>(
  (Object.keys(shapeKeys) as Array<keyof typeof shapeKeys>).map(tool => [shapeKeys[tool], tool])
);
const request='celsketch:assign-command';
export function assignCommand(id:string){
  return (e:MouseEvent)=>{
    e.preventDefault();
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent(request,{detail:id}));
  };
}

// Publish only committed renders. Nested menus may be unmounted when a key fires.
let active:Map<string,Command>|undefined;
export function registeredCommand(id:string){ return active?.get(id) }

export function useMenuCommands(blocked:boolean,close:()=>void){
  const keys=useCommandKeys(s=>s.keys);
  const commands=new Map<string,Command>();
  useLayoutEffect(()=>{
    active=blocked?undefined:commands;
    return ()=>{if(active===commands)active=undefined};
  });
  return (id:string,label:string,run:()=>void,disabled=false,action?:ShortcutActionId)=>{
    commands.set(id,{label,run:()=>{close();run()},disabled,action});
    const key=formatShortcutLabel(keys[id]);
    return {
      'data-command':id,
      title:[label,key,'Clique direito para atribuir atalho'].filter(Boolean).join(' · '),
      onClick:run,
      onContextMenu:(e:MouseEvent)=>{assignCommand(id)(e);close()}
    };
  };
}

function conflict(id:string,key:string){
  const owner=commandOwner(key);
  if(owner&&owner!==id)return 'Já usado por '+(active?.get(owner)?.label||'outro comando')+'.';
  const standard=SHORTCUT_DEFINITIONS.find(d=>d.defaultKey===key);
  if(standard)return 'Atalho padrão de '+standard.label+'.';
  if(['shift+f6','alt+shift+g'].includes(key))return 'Combinação reservada pelo editor.';
  return toolShortcutConflict(null,key,useHarmonyStore.getState().customShortcuts);
}

function blocked(){
  const s=useHarmonyStore.getState();
  return !active||s.showWelcome||hasAnyBlockingModal(s)||
    document.querySelector('dialog[open],[aria-modal="true"],[role="dialog"],.modal-overlay');
}

export function useCommandShortcuts(){
  const [editing,setEditing]=useState<{id:string;label:string;action?:ShortcutActionId}>();
  const keys=useCommandKeys(s=>s.keys);
  useLayoutEffect(()=>{
    function edit(e:Event){
      const id=(e as CustomEvent<string>).detail;
      const command=active?.get(id);
      if(command&&!blocked())setEditing({id,label:command.label,action:command.action});
    }
    function dispatch(e:KeyboardEvent){
      if(!active||e.defaultPrevented||e.isComposing||isTextEditingTarget(e.target)||
        isTextEditingTarget(document.activeElement)||
        (e.target instanceof Element&&e.target.closest('[role="textbox"],[role="searchbox"]')))return;
      const key=keyboardEventToCombo(e);
      if(!key)return;
      const id=commandOwner(key);
      const state=useHarmonyStore.getState();
      const shortcuts=state.customShortcuts;
      // Resolve direct selections before App's legacy group shortcuts.
      const shape=shapeByKey.get(key);
      // M returns to the last selection tool used (e.g. lasso), never
      // forces the basic rectangle; Shift+M cycles the selection group.
      const selection=key==='m'?state.lastSelectionTool:undefined;
      const direct=key===shortcuts.tool_rectangle?'rectangle':
        (shape||selection)&&!Object.values(shortcuts).includes(key)?shape||selection:undefined;
      if(key==='shift+m'&&!id&&!blocked()&&!Object.values(shortcuts).includes(key)){
        e.preventDefault();
        e.stopImmediatePropagation();
        if(!e.repeat)state.activateSelectionGroup(true);
        return;
      }
      if(direct&&!id&&!blocked()){
        e.preventDefault();
        e.stopImmediatePropagation();
        if(!e.repeat)state.setTool(direct);
        return;
      }
      const command=id&&active.get(id);
      if(!id||!command||command.disabled||command.action||conflict(id,key)||blocked())return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if(!e.repeat)command.run();
    }
    window.addEventListener(request,edit);
    window.addEventListener('keydown',dispatch,true);
    return ()=>{
      window.removeEventListener(request,edit);
      window.removeEventListener('keydown',dispatch,true);
    };
  },[]);
  if(!editing)return null;
  const {id,label,action}=editing;
  const close=()=>setEditing(undefined);
  return action?<ToolShortcutDialog action={action} close={close}/>:
    <ShortcutDialog key={id} label={label} current={keys[id]||''} close={close}
      validate={key=>conflict(id,key)} apply={key=>saveCommandKey(id,key)}/>;
}
