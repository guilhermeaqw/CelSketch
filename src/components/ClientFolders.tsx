import { useEffect, useRef, useState } from 'react';
import { Folder, FolderPlus, Pencil, Trash2 } from 'lucide-react';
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
  const toolbar = <>
    <div className="client-bar">
      <Folder size={16} aria-hidden="true"/>
      <select aria-label="Filtrar por pasta de cliente" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">Todos os projetos ({all.length})</option>
        <option value="recent">Recentes ({recents.length})</option>
        <option value="">Sem pasta</option>
        <optgroup label="Clientes">{options}</optgroup>
      </select>
      <button onClick={()=>setEdit('create')}><FolderPlus size={16}/>Nova pasta</button>
      {selected && <>
        <button title="Renomear pasta" aria-label="Renomear pasta" onClick={()=>setEdit('rename')}><Pencil size={15}/></button>
        <button title="Remover pasta" aria-label="Remover pasta" onClick={()=>setEdit('remove')}><Trash2 size={15}/></button>
      </>}
    </div>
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
        {edit==='create' && <p>Use o seletor em cada projeto para movê-lo. Os arquivos ficam no local original.</p>}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={()=>{setEdit(undefined);setError('')}}>Cancelar</button>
          <button type="submit">{edit==='remove'?'Remover':edit==='create'?'Criar pasta':'Salvar'}</button>
        </footer>
      </form>
    </dialog>}
  </>;

  function picker(path:string,title:string) {
    const id = data.projects[path] || '';
    return <label className="client-picker" data-assigned={!!id} title={names.get(id) || 'Mover para pasta'}
      onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
      <Folder size={13} aria-hidden="true"/>
      <select aria-label={'Mover '+title+' para pasta'} value={id}
        onChange={e=>commit({ kind:'move', path, id:e.target.value })}>
        <option value="">Sem pasta</option>
        {options}
      </select>
    </label>;
  }
  return { toolbar, picker, paths, forget:(path:string)=>commit({kind:"forget",path}), recentOnly:filter==='recent', sortable:!query && (filter==='all'||filter==='recent') };
}
