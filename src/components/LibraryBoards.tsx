import { useEffect, useState, type DragEvent } from 'react';
import { PanelsTopLeft, Plus, FolderPlus } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { BoardDrawer, Progress } from './BoardDrawer';
import { organize, countTasks, type Board } from './boardModel';
import './LibraryBoards.css';

const prefix='celsketch_board_v1:';
const event='celsketch-board-change';
const mime='application/x-celsketch-board';
function read(){
  const result:Board[]=[];
  for(const key of Object.keys(localStorage)){
    if(!key.startsWith(prefix))continue;
    try{
      const b=JSON.parse(localStorage.getItem(key)??'null');
      if(b && key===prefix+b.id && Array.isArray(b.lists) && b.lists.every((l:any)=>Array.isArray(l?.tasks)))result.push(b);
    }catch{ /* Leave unreadable entries untouched. */ }
  }
  return result;
}

function useBoards(projects:string[],folders?:Map<string,string>){
  const [boards,setBoards]=useState(read);
  const [active,open]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{
    const sync=()=>setBoards(read());
    const external=(e:StorageEvent)=>{if(!e.key||e.key.startsWith(prefix))sync()};
    window.addEventListener(event,sync);
    window.addEventListener('storage',external);
    return ()=>{window.removeEventListener(event,sync);window.removeEventListener('storage',external)};
  },[]);
  function save(board:Board,remove=false){
    try{
      if(remove)localStorage.removeItem(prefix+board.id);
      else localStorage.setItem(prefix+board.id,JSON.stringify(board));
      setError('');
      window.dispatchEvent(new Event(event));
      return true;
    }catch{
      setError('Não foi possível salvar o quadro. Verifique o espaço disponível.');
      return false;
    }
  }
  const board=boards.find(b=>b.id===active);
  const drawer=board?<BoardDrawer key={active} board={board} folders={folders} projects={projects}
    close={()=>open('')} update={patch=>save({...board,...patch})} error={error}
    remove={()=>{if(save(board,true))open('')}}/>:error?<p role="alert">{error}</p>:null;
  return {boards,open,save,drawer};
}

export function LinkedBoards(){
  const path=useHarmonyStore(s=>s.projectPath);
  const {boards,open,drawer}=useBoards([]);
  if(!path)return null;
  const linked=boards.filter(b=>b.project===path);
  return linked.length?<div className="linked-boards">{linked.map(b=>
    <button key={b.id} onClick={()=>open(b.id)}><PanelsTopLeft size={14}/>{b.title||'Sem título'}<Progress count={countTasks(b)}/></button>
  )}{drawer}</div>:null;
}

export function useLibraryBoards(paths:string[],names:Map<string,string>,byId:Map<string,{parentId?:string}>,
  projects:Record<string,string>,filter:string){
  const {boards,open,save,drawer}=useBoards(paths,names);
  const {groups,progress}=organize(boards,byId,projects);
  const [menu,setMenu]=useState(false);
  function create(){
    const id=crypto.randomUUID();
    if(save({id,folder:names.has(filter)?filter:'',project:'',title:'Novo quadro',description:'',notes:'',
      lists:[{id:crypto.randomUUID(),title:'Tarefas',tasks:[]}]}))open(id);
  }
  function target(folder:string,project=''){
    return {
      onDragOver(e:DragEvent){
        if(!e.dataTransfer.types.includes(mime))return;
        e.preventDefault();e.stopPropagation();
        e.currentTarget.setAttribute('data-board-over','');
      },
      onDragLeave(e:DragEvent){e.currentTarget.removeAttribute('data-board-over')},
      onDrop(e:DragEvent){
        e.currentTarget.removeAttribute('data-board-over');
        const b=boards.find(item=>item.id===e.dataTransfer.getData(mime));
        if(!b)return;
        e.preventDefault();e.stopPropagation();
        if(!project&&b.project&&!confirm('Desvincular o quadro do projeto e mover para esta pasta?'))return;
        save({...b,project,folder});
      }
    };
  }
  function rows(id:string,depth:number){
    return groups.get(id)?.map(b=><button className="board-row" key={b.id}
      style={{marginLeft:Math.min(60,depth*15)}} draggable title={b.title||'Sem título'}
      onDragStart={e=>{e.dataTransfer.setData(mime,b.id);e.dataTransfer.effectAllowed='move'}}
      onClick={()=>open(b.id)}><PanelsTopLeft size={14}/><span>{b.title||'Sem título'}</span>
      <Progress count={countTasks(b)}/></button>);
  }
  function badge(path:string){
    const linked=boards.filter(b=>b.project===path);
    return linked.length?<div className="board-badges" onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
      {linked.map(b=><button key={b.id} title={b.title||'Sem título'} onClick={()=>open(b.id)}><PanelsTopLeft size={14}/></button>)}
    </div>:null;
  }
  return {rows,badge,drawer,target,groups,progress,save,
    add:(folder:()=>void)=><div className="board-create" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setMenu(false)}}
      onKeyDown={e=>{if(e.key==='Escape')setMenu(false)}}>
      <button title="Adicionar" aria-label="Adicionar" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Plus size={16}/></button>
      {menu&&<div><button aria-label="Nova pasta" onClick={()=>{setMenu(false);folder()}}><FolderPlus size={15}/>Nova pasta</button>
        <button onClick={()=>{setMenu(false);create()}}><PanelsTopLeft size={15}/>Novo quadro</button></div>}
    </div>};
}
