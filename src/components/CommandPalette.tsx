import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { hasAnyBlockingModal } from '../store/storeHelpers';
import { isTextEditingTarget } from '../utils/appUtils';
import { editorCommands, filterCommands, type SearchProps, type Command } from './editorSearch';
import { assignCommand } from './useCommandShortcuts';
import { ToolShortcutDialog } from './ToolShortcutDialog';
import { useCommandKeys } from './commandKeys';
import { formatShortcutLabel, type ShortcutActionId } from '../utils/shortcuts';
import './CommandPalette.css';

export function CommandPalette(props:SearchProps){
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const [commands,setCommands]=useState<Command[]>([]);
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('');
  const [index,setIndex]=useState(0);
  const [tool,setTool]=useState<ShortcutActionId>();
  const searchKey=useCommandKeys(s=>s.keys['menu:search']);
  const reserved=useHarmonyStore(s=>Object.values(s.customShortcuts).some(key=>key?.toLowerCase()==='f3'));
  const results=filterCommands(commands,category,query);
  const blocked=useHarmonyStore(hasAnyBlockingModal)||props.blocked;
  function open(){
    const state=useHarmonyStore.getState();
    if(blocked||state.showWelcome||hasAnyBlockingModal(state)||
      document.querySelector('dialog[open],[aria-modal="true"],[role="dialog"],.modal-overlay'))return;
    props.prepare();
    setCommands(editorCommands(props));
    setIndex(0);setQuery('');setCategory('');
    dialog.current!.showModal();
    input.current!.focus();
  }
  function close(){
    dialog.current?.close();
    setCommands([]);
  }
  function execute(command?:Command){
    if(!command||blocked||!dialog.current?.open)return;
    close();
    command.run();
  }
  function assign(event:React.MouseEvent,command?:Command){
    event.preventDefault();
    event.stopPropagation();
    if(blocked)return;
    close();
    if(command?.action)setTool(command.action);
    else assignCommand(command?.id??'menu:search')(event);
  }
  useLayoutEffect(()=>{
    window.addEventListener('celsketch:open-search',open);
    return ()=>window.removeEventListener('celsketch:open-search',open);
  });
  function handleKey(e:KeyboardEvent){
    if(!dialog.current?.open){
      if(e.key!=='F3'||reserved||e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||
        isTextEditingTarget(e.target)||isTextEditingTarget(document.activeElement)||
        (e.target instanceof Element&&e.target.closest('[role="textbox"],[role="searchbox"]')))return;
      if(!e.repeat)open();
      if(dialog.current?.open){e.preventDefault();e.stopImmediatePropagation()}
      return;
    }
    // Isolate native editing and navigation from canvas capture listeners.
    e.stopImmediatePropagation();
    if(e.isComposing)return;
    if(e.key==='Escape'||e.key==='F3'){
      e.preventDefault();
      if(!e.repeat)close();
    }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const n=results.length;
      if(n)setIndex(i=>(i+(e.key==='ArrowDown'?1:-1)+n)%n);
      input.current?.focus();
    }else if(e.key==='Enter'&&e.target===input.current){
      e.preventDefault();
      if(!e.repeat)execute(results[index]);
    }
  }
  const latest=useRef(handleKey);
  useLayoutEffect(()=>{latest.current=handleKey});
  useLayoutEffect(()=>{
    const key=(event:KeyboardEvent)=>latest.current(event);
    window.addEventListener('keydown',key,true);
    return ()=>window.removeEventListener('keydown',key,true);
  },[]);
  useLayoutEffect(()=>{
    if(blocked&&dialog.current?.open)close();
  },[blocked]);
  useLayoutEffect(()=>{
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'});
  },[index,query,category,commands]);

  return <>
    <button className="win-ctrl-btn command-trigger" onContextMenu={e=>assign(e)}
      title={['Pesquisar comandos',reserved?'':'F3',formatShortcutLabel(searchKey)].filter(Boolean).join(' · ')}
      aria-label="Pesquisar comandos" aria-haspopup="dialog" onClick={open}><Search size={14}/></button>
    {tool&&<ToolShortcutDialog action={tool} close={()=>setTool(undefined)}/>}
    {createPortal(<dialog ref={dialog} className="command-palette no-drag" aria-label="Pesquisar comandos"
      onCancel={e=>{e.preventDefault();close()}} onClick={e=>{
        if(e.target===dialog.current)close();
      }}>
      <div className="command-search">
        <Search size={18}/>
        <input ref={input} role="combobox" aria-expanded={commands.length>0} aria-controls="command-results"
          aria-activedescendant={results[index]?'command-'+index:undefined} aria-label="Pesquisar comandos"
          onContextMenu={e=>{if(!query.trim()||results[index])assign(e,query.trim()?results[index]:undefined)}}
          placeholder="Pesquisar comandos ou atalhos…" autoComplete="off" spellCheck={false}
          value={query} onChange={e=>{setQuery(e.target.value);setIndex(0)}}/>
        <button title="Fechar pesquisa" onClick={close}><X size={16}/></button>
      </div>
      <div className="command-filters" role="group" aria-label="Categorias">
        {['',...new Set(commands.map(c=>c.category))].map(name=>
          <button key={name} aria-pressed={name===category} onClick={()=>{
            setCategory(name);setIndex(0);input.current?.focus();
          }}>{name||'Todos'}</button>)}
      </div>
      <div id="command-results" role="listbox" aria-label="Comandos">
        {results.map((c,i)=><button type="button" role="option" tabIndex={-1} id={'command-'+i}
          key={c.id} title="Clique direito para atribuir atalho" onContextMenu={e=>assign(e,c)} aria-selected={i===index} onMouseDown={e=>e.preventDefault()}
          onClick={()=>execute(c)}>
          <span>{c.label}</span><small>{c.category}</small>{c.shortcut&&<kbd>{c.shortcut}</kbd>}
        </button>)}
        {!results.length&&<p>Nenhum comando encontrado. Tente outro termo ou categoria.</p>}
      </div>
      <footer><span aria-live="polite">{results.length} {results.length===1?'comando':'comandos'}</span>
        Enter Executar　 Clique direito Atribuir atalho</footer>
    </dialog>,document.body)}
  </>;
}
