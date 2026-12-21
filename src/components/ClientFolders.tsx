import { useLibraryBoards } from './LibraryBoards';
import { CommissionFields, CommissionSummary, readCommission } from './Commission';
import { Progress } from './BoardDrawer';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useFolderDrag } from "./useFolderDrag";
import { Inbox, ChevronRight, Clock, Files, Folder, FolderOpen, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { folderContents, folderIndex, libraryKey, normalize, readLibrary, updateLibrary, type Action, type Library } from './clientLibrary';
import './ClientFolders.css';

export function useClientFolders(recents: string[], search: string) {
  const [data,setData] = useState<Library>({ clients: [], projects: {} });
  const [error,setError] = useState('');
  const [expanded,setExpanded]=useState(true);
  const [filter,setFilter] = useState('all');
  const [edit,setEdit] = useState<'create'|'rename'|'remove'>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [closed,setClosed]=useState(new Set<string>());
  const [destination,setDestination]=useState('');
  const {paths:names,children,byId}=folderIndex(data.clients);
  const selected = byId.get(filter)?.name;
  const parent = byId.get(filter)?.parentId ?? '';
  function begin(id:string) {
    setExpanded(true);
    setDestination(id);
    setEdit('create');
  }
  function ancestors(id:string) {
    const chain:string[]=[];
    for(let p=byId.get(id)?.parentId;p;p=byId.get(p)?.parentId) chain.push(p);
    return chain;
  }
  const query = normalize(search);
  const all = [...new Set([...recents, ...Object.keys(data.projects)])];
  const boards=useLibraryBoards(all,names,byId,data.projects,filter);
  const paths = (filter === 'recent' ? recents : all).filter(path => {
    const id = data.projects[path] || '';
    return (filter === 'all' || filter === 'recent' || filter === id) &&
      (!query || normalize(path).includes(query) || normalize(names.get(id) || '').includes(query));
  });

  function commit(action: Action) {
    try {
      const current = readLibrary();
      const next = updateLibrary(current, recents, action);
      if (next !== current) localStorage.setItem(libraryKey, JSON.stringify(next));
      setData(next);
      setError('');
      return true;
    } catch (e) {
      setError(e instanceof Error && !(e instanceof DOMException) && !(e instanceof SyntaxError)
        ? e.message : 'Não foi possível salvar a Biblioteca. Verifique o armazenamento local.');
      return false;
    }
  }

  useEffect(() => {
    const sync = () => commit({kind:'sync'});
    sync();
    const listener = (e: StorageEvent) => {
      if (e.key === libraryKey || e.key === null) sync();
    };
    window.addEventListener('storage',listener);
    return () => window.removeEventListener('storage',listener);
  },[recents]);

  useEffect(() => {
    if (filter && filter !== 'all' && filter !== 'recent' && !selected) {
      setFilter('all');
      setEdit(undefined);
    }
  },[filter,selected]);
  useEffect(() => {
    if (edit) dialog.current?.showModal();
  },[edit]);

  const options = [...names].map(([id,label]) => <option key={id} value={id}>{label}</option>);
  const {counts,folders}=folderContents({paths:names,children,byId},filter,all,data.projects,query);
  const subfolders=folders.length ? <nav className="library-subfolders" aria-label="Subpastas">
    {folders.map(({id,name})=><button type="button" key={id} {...boards.target(id)} title={name} data-library-folder={id}
      data-folder-parent={id} onClick={()=>{
        setExpanded(true);
        const next=new Set(closed);
        for(const ancestor of ancestors(id))next.delete(ancestor);
        setClosed(next);
        setFilter(id);
      }}>
      <Folder size={17} aria-hidden/><span>{name}</span>
      <small>{counts.get(id)??0} {counts.get(id)===1?'projeto':'projetos'}</small>
      <ChevronRight size={14} aria-hidden/>
    </button>)}
  </nav> : null;
  const title = selected ?? (filter === 'recent' ? 'Recentes' : filter === '' ? 'Sem pasta' : 'Biblioteca');
  const drag=useFolderDrag(byId,id=>{
    setClosed(prev=>{
      if(!prev.has(id))return prev;
      const next=new Set(prev);
      next.delete(id);
      return next;
    });
  },(id,parentId,placement)=>{
    if(commit({kind:'reparent',id,parentId,placement})) {
      setExpanded(true);
      setClosed(prev=>{
        const next=new Set(prev);
        next.delete(parentId);
        return next;
      });
    }
  });
  function row(id: string, name: string, count: number) {
    const active = filter === id;
    const Icon = !id ? Inbox : id === 'all' ? Files : id === 'recent' ? Clock : active ? FolderOpen : Folder;
    return <button key={id} type="button" {...(byId.has(id)||!id?boards.target(id):{})} aria-pressed={active} title={names.get(id) ?? name}
      data-folder-parent={byId.has(id)?id:undefined}
      aria-keyshortcuts={byId.has(id)?'Alt+ArrowUp Alt+ArrowDown':undefined}
      onKeyDown={e=>{
        if(!byId.has(id)||!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key))return;
        e.preventDefault();
        const parentId=byId.get(id)?.parentId??'';
        const peers=children.get(parentId)??[];
        const up=e.key==='ArrowUp';
        const anchor=peers[peers.findIndex(c=>c.id===id)+(up?-1:1)]?.id;
        if(anchor)commit({kind:'reparent',id,parentId,placement:{anchor,side:up?'before':'after'}});
      }}
      onPointerDown={e=>drag.start(e,id)}
      data-library-folder={id === 'all' || id === 'recent' ? undefined : id} onClick={e => {if(!byId.has(id)||!e.detail||!drag.suppressed.current)setFilter(id)}}>
      <Icon size={15} aria-hidden/><span>{name}</span>{boards.progress.has(id)?<Progress count={boards.progress.get(id)}/>:<small>{count}</small>}
    </button>;
  }
  const sidebar = <nav className="library-folders" aria-label="Organizar projetos">
    {row('all','Todos',all.length)}
    {row('recent','Recentes',recents.length)}
    {row('','Sem pasta',counts.get('') ?? 0)}
    <div className="folder-heading" data-folder-parent="">
      <button className="folder-toggle" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><ChevronRight size={13}/>{drag.dragging?'Mover para raiz':'Pastas e quadros'}</button>
      {boards.add(()=>begin(''))}
    </div>
    {boards.drawer}
    {expanded && <>
    {boards.rows('',0)}
    {[...names.keys()].map(id=>{
      const chain=ancestors(id);
      if(chain.some(p=>closed.has(p))) return null;
      const name=byId.get(id)!.name;
      return <Fragment key={id}><div className="folder-node" data-folder-parent={id} data-child={!!chain.length} style={{marginLeft:Math.min(48,chain.length*15)}}>
        {children.has(id)||boards.groups.has(id) ? <button className="branch-toggle" aria-label={'Subpastas de '+name}
          aria-expanded={!closed.has(id)} onClick={()=>{
            const next=new Set(closed);
            if(!next.delete(id)) next.add(id);
            setClosed(next);
          }}><ChevronRight size={13}/></button> : <span/>}
        {row(id,name,counts.get(id) ?? 0)}
      </div>{!closed.has(id)&&boards.rows(id,chain.length+1)}</Fragment>;
    })}
    </>}
  </nav>;
  const actions = selected && <div className="folder-actions">
    <button title="Nova subpasta" aria-label="Nova subpasta" onClick={()=>begin(filter)}><FolderPlus size={16}/></button>
    <button title="Editar pasta e cobrança" aria-label="Editar pasta e cobrança" onClick={()=>setEdit('rename')}><Pencil size={15}/></button>
    <button title="Remover pasta" aria-label="Remover pasta" onClick={()=>setEdit('remove')}><Trash2 size={15}/></button>
  </div>;
  const currentFolder=byId.get(filter);
  const toolbar = <>
    {currentFolder?.commission && <CommissionSummary key={filter} folder={currentFolder} byId={byId} onEdit={()=>setEdit('rename')}
      projects={data.projects} groups={boards.groups} toggle={path=>commit({kind:'complete',id:filter,path})}
      setPrice={(path,price)=>commit({kind:"price",id:filter,path,price})}
      update={board=>boards.save(board)}/>}
    {!edit && error && <p role="alert">{error}</p>}
    {edit && <dialog className="client-dialog" role="dialog" ref={dialog} aria-labelledby="client-title"
      onCancel={()=>{setEdit(undefined);setError('')}}>
      <form onSubmit={e=>{
        e.preventDefault();
        const id = edit === 'create' ? crypto.randomUUID() : filter;
        const name = String(new FormData(e.currentTarget).get('client') || '');
        const parentId=String(new FormData(e.currentTarget).get('parent') || '');
        if (!commit(edit === 'remove' ? {kind:edit,id} : {kind:edit,id,name,parentId,commission:readCommission(new FormData(e.currentTarget))})) return;
        if (edit === 'remove') setFilter(parent || 'all');
        else {
          const next=new Set(closed);
          next.delete(parentId);
          ancestors(parentId).forEach(p=>next.delete(p));
          setClosed(next);
          setExpanded(true);
          if (edit!=='create') setFilter(id);
        }
        setEdit(undefined);
      }}>
        <h2 id="client-title">{edit==='create'?(destination?'Nova subpasta':'Nova pasta'):edit==='rename'?'Editar pasta':'Remover pasta?'}</h2>
        {edit === 'remove' ? <p>Os projetos de “{selected}” irão para “{names.get(parent) || 'Sem pasta'}”. As subpastas subirão um nível. Nenhum arquivo será apagado.</p> :
          <label>Nome da pasta<input autoFocus required name="client" maxLength={80} defaultValue={edit==='rename'?selected:''}/></label>}
        {edit!=='remove' && <label>Local
          <select name="parent" defaultValue={edit==='create'?destination:parent}>
            <option value="">Raiz da biblioteca</option>
            {options.filter(o=>edit==='create' || (o.props.value!==filter && !ancestors(o.props.value).includes(filter)))}
          </select>
        </label>}
        {edit!=='remove' && <CommissionFields value={edit==='rename'?currentFolder?.commission:undefined}/>}
        {edit==='create' && <p>Arraste projetos para a pasta na lateral. Os arquivos continuam no local original.</p>}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={()=>{setEdit(undefined);setError('')}}>Cancelar</button>
          <button type="submit">{edit==='remove'?'Remover':edit==='create'?'Criar pasta':'Salvar'}</button>
        </footer>
      </form>
    </dialog>}
  </>;

  const selectedName = (id:string) => id ? 'Mover para outra pasta · ' + names.get(id) : 'Mover para pasta';
  function picker(path:string,title:string) {
    const id = data.projects[path] || '';
    return <label className="client-picker" data-assigned={!!id} title={selectedName(id)}
      onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
      <Folder size={13} aria-hidden="true"/>
      <select aria-label={'Mover '+title+' para pasta'} value={id}
        onChange={e=>commit({ kind:'move', path, id:e.target.value })}>
        <option value="">Sem pasta</option>
        {options}
      </select>
    </label>;
  }
  const move = (path:string, id:string) => commit({kind:'move',path,id});
  return { destination:selected?{id:filter,name:names.get(filter)!}:undefined, boards, sidebar, subfolders, title, parentLink:parent && <button className="folder-back" title={names.get(parent)} onClick={()=>setFilter(parent)}>‹ {byId.get(parent)?.name}</button>, allSelected:filter==='all', actions, move, reset:()=>setFilter('all'), toolbar, picker, paths, forget:(path:string)=>commit({kind:"forget",path}), recentOnly:filter==='recent', sortable:!query && (filter==='all'||filter==='recent') };
}
