import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, X } from 'lucide-react';
import { countTasks, type Board, type Count, type List } from './boardModel';

export function Progress({count}:{count?:Count}){
  if(!count?.total)return null;
  const value=Math.min(count.done===count.total?100:99, Math.round(100*count.done/count.total));
  return <small className="board-progress" title={count.done+' de '+count.total+' tarefas concluídas'}>
    <i><b style={{width:value+'%'}}/></i>{value}%</small>;
}

function Checklist({list,save,remove}:{list:List;save:(l:List)=>void;remove:()=>void}){
  const [text,setText]=useState('');
  return <section>
    <div><input aria-label="Título da lista" value={list.title} placeholder="Lista"
      onChange={e=>save({...list,title:e.target.value})}/>
      <button title="Excluir lista" onClick={()=>{if(!list.tasks.length||confirm('Excluir a lista e suas tarefas?'))remove()}}><Trash2/></button></div>
    {list.tasks.map(t=>{
      const patch=(change:Partial<typeof t>)=>save({...list,tasks:list.tasks.map(item=>item===t?{...t,...change}:item)});
      return <div key={t.id}>
        <input type="checkbox" aria-label={'Concluir '+t.text} checked={t.done} onChange={()=>patch({done:!t.done})}/>
        <input aria-label="Tarefa" value={t.text} onChange={e=>patch({text:e.target.value})}/>
        <button title="Excluir tarefa" onClick={()=>save({...list,tasks:list.tasks.filter(item=>item!==t)})}><X/></button>
      </div>;
    })}
    <form onSubmit={e=>{
      e.preventDefault();
      if(!text.trim())return;
      save({...list,tasks:[...list.tasks,{id:crypto.randomUUID(),text:text.trim(),done:false}]});
      setText('');
    }}>
      <input placeholder="Adicionar tarefa" aria-label="Adicionar tarefa" value={text} onChange={e=>setText(e.target.value)}/>
      <button title="Adicionar tarefa"><Plus/></button>
    </form>
  </section>;
}

export function BoardDrawer({board,folders,projects,update,close,remove,error}:{
  board:Board;folders?:Map<string,string>;projects:string[];update:(patch:Partial<Board>)=>void;
  close:()=>void;remove:()=>void;error:string;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    el.querySelector('input')?.select();
    return ()=>el.close();
  },[]);
  const {lists}=board;
  return createPortal(<dialog ref={dialog} className="board-drawer" aria-label="Quadro" onCancel={close}
    onKeyDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
    <header><input aria-label="Nome do quadro" placeholder="Sem título" value={board.title}
      onChange={e=>update({title:e.target.value})}/><button title="Fechar quadro" onClick={close}><X/></button></header>
    {error && <p role="alert">{error}</p>}
    <Progress count={countTasks(board)}/>
    {folders && <div>
      <select aria-label="Selecione um projeto ou uma pasta"
        value={board.project?'project:'+board.project:folders.has(board.folder)?'folder:'+board.folder:''}
        onChange={e=>{
          const value=e.target.value;
          update(value.startsWith('project:')?{project:value.slice(8),folder:''}:{project:'',folder:value.slice(7)});
        }}>
        <option value="" hidden>Selecione um projeto ou uma pasta</option>
        {!!folders.size && <optgroup label="Pastas">
          {[...folders].map(([id,name])=><option key={id} value={'folder:'+id}>{name}</option>)}
        </optgroup>}
        {(projects.length>0||board.project) && <optgroup label="Projetos">
          {[...new Set([...projects,board.project])].filter(Boolean).map(path=>
            <option key={path} title={path} value={'project:'+path}>{path.split(/[\\/]/).pop()?.replace(/\.celsketch$/i,'')}</option>)}
        </optgroup>}
        <option value="folder:">Manter só na biblioteca</option>
      </select>
    </div>}
    <details>
      <summary>Descrição e anotações</summary>
      <label>Descrição<textarea rows={2} aria-label="Descrição" placeholder="Descrição do quadro" value={board.description}
        onChange={e=>update({description:e.target.value})}/></label>
      <label>Anotações<textarea rows={4} aria-label="Anotações" placeholder="Ideias e referências" value={board.notes}
        onChange={e=>update({notes:e.target.value})}/></label>
    </details>
    {lists.map(l=><Checklist key={l.id} list={l}
      save={next=>update({lists:lists.map(item=>item===l?next:item)})}
      remove={()=>update({lists:lists.filter(item=>item!==l)})}/>)}
    <button onClick={()=>update({lists:[...lists,{id:crypto.randomUUID(),title:'',tasks:[]}]})}><Plus/>Nova lista</button>
    <footer>{!error && <span>Salvo neste dispositivo</span>}
      <button onClick={()=>{if(confirm('Excluir este quadro e todas as tarefas?'))remove()}}><Trash2/>Excluir quadro</button>
    </footer>
  </dialog>,document.body);
}
