import { useEffect, useRef, useState } from 'react';
import { Clock, Files, Folder, FolderOpen, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { libraryKey, normalize, readLibrary, updateLibrary, type Action, type Library } from './clientLibrary';
import './ClientFolders.css';

export function useClientFolders(recents: string[], search: string) {
  const [data,setData] = useState<Library>({ clients: [], projects: {} });
  const [error,setError] = useState('');
  const [filter,setFilter] = useState('all');
  const [edit,setEdit] = useState<'create'|'rename'|'remove'>();
  const dialog = useRef<HTMLDialogElement>(null);
  const names = new Map(data.clients.map(c => [c.id,c.name]));
  const selected = names.get(filter);
  const query = normalize(search);
  const all = [...new Set([...recents, ...Object.keys(data.projects)])];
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

  const options = data.clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>);
  const counts = new Map<string, number>();
  for (const path of all) {
    const id = data.projects[path] || '';
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const title = selected ?? (filter === 'recent' ? 'Recentes' : filter === '' ? 'Sem pasta' : 'Biblioteca');
  function row(id: string, name: string, count: number) {
    const active = filter === id;
    const Icon = id === 'all' ? Files : id === 'recent' ? Clock : active ? FolderOpen : Folder;
    return <button key={id} type="button" aria-pressed={active} title={name}
      data-library-folder={id === 'all' || id === 'recent' ? undefined : id} onClick={() => setFilter(id)}>
      <Icon size={15} aria-hidden/><span>{name}</span><small>{count}</small>
    </button>;
  }
  const sidebar = <nav className="library-folders" aria-label="Organizar projetos">
    {row('all','Todos',all.length)}
    {row('recent','Recentes',recents.length)}
    {row('','Sem pasta',counts.get('') ?? 0)}
    <div className="folder-heading">Pastas
      <button title="Nova pasta" aria-label="Nova pasta" onClick={()=>setEdit('create')}><FolderPlus size={16}/></button>
    </div>
    {data.clients.map(c => row(c.id,c.name,counts.get(c.id) ?? 0))}
    {!data.clients.length && <button onClick={()=>setEdit('create')}>Criar pasta</button>}
  </nav>;
  const actions = selected && <div className="folder-actions">
    <button title="Renomear pasta" aria-label="Renomear pasta" onClick={()=>setEdit('rename')}><Pencil size={15}/></button>
    <button title="Remover pasta" aria-label="Remover pasta" onClick={()=>setEdit('remove')}><Trash2 size={15}/></button>
  </div>;
  const toolbar = <>
    {!edit && error && <p role="alert">{error}</p>}
    {edit && <dialog className="client-dialog" role="dialog" ref={dialog} aria-labelledby="client-title"
      onCancel={()=>{setEdit(undefined);setError('')}}>
      <form onSubmit={e=>{
        e.preventDefault();
        const id = edit === 'create' ? crypto.randomUUID() : filter;
        const name = String(new FormData(e.currentTarget).get('client') || '');
        if (!commit(edit === 'remove' ? {kind:edit,id} : {kind:edit,id,name})) return;
        if (edit === 'remove') setFilter('all');
        setEdit(undefined);
      }}>
        <h2 id="client-title">{edit==='create'?'Nova pasta':edit==='rename'?'Renomear pasta':'Remover pasta?'}</h2>
        {edit === 'remove' ? <p>Os projetos de “{selected}” ficarão em “Sem pasta”. Nenhum arquivo será apagado.</p> :
          <label>Nome da pasta<input autoFocus required name="client" maxLength={80} defaultValue={edit==='rename'?selected:''}/></label>}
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
  return { sidebar, title, actions, move, reset:()=>setFilter('all'), toolbar, picker, paths, forget:(path:string)=>commit({kind:"forget",path}), recentOnly:filter==='recent', sortable:!query && (filter==='all'||filter==='recent') };
}
