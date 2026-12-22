import type { PreviewBoard } from './BoardPreview';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readPureRef } from '../../utils/importPureRef';
import { appendBoard, cloneBoard, readBoardFile } from './importBoard';
import type { useReferenceBoardSync } from './useReferenceBoardSync';

type Board = ReturnType<typeof useReferenceBoardSync>;
type Entry = { id:string; name:string; count:number; cover?:string;extras?:string[] };

export function useRecentBoards(board:Board, visible:boolean, fit:()=>void,
  reset:()=>void, notify:(message:string)=>void) {
  const [preview,setPreview]=useState<PreviewBoard|null>(null);
  const [entries,setEntries] = useState<Entry[]>([]);
  const [pages,setPages]=useState<string[]>([]);
  const [last,setLast]=useState(false);
  const [listing,setListing]=useState(false);
  const [failed,setFailed]=useState(false);
  const [busy,setBusy] = useState(false);
  const generation = useRef(0);
  const pending = useRef('');
  const current = useRef(board);
  current.current = board;
  const version = board.boardVersion.current;
  const empty=board.items.length===0;

  async function refresh() {
    if (busy || listing) return;
    await loadFirst();
  }

  async function loadFirst(){
    const token=++generation.current;
    setListing(true);
    setFailed(false);
    setEntries([]);
    setPages([]);
    setLast(false);
    try {
      const list=await window.harmonyAPI?.refListRecentProjects?.();
      if (token!==generation.current) return;
      if (!list) setFailed(true);
      else setEntries(list);
    } catch {
      if (token===generation.current) setFailed(true);
    } finally {
      if (token===generation.current) setListing(false);
    }
  }

  useEffect(()=>{
    setBusy(false);
    setPreview(null);
    // A populated board only needs other projects when the picker opens.
    if (visible && empty) void loadFirst();
    else {
      setListing(false);
      setEntries([]);
      setPages([]);
      setFailed(false);
    }
    return ()=>{ generation.current++; };
  },[visible,version,empty]);

  useLayoutEffect(()=>{
    if (!pending.current || !board.items.some(i=>i.id===pending.current)) return;
    pending.current='';
    fit();
  },[board.items,fit]);

  async function page(next:boolean){
    if(busy||!entries.length||(!next&&!pages.length))return;
    const token=generation.current;
    const trail=next?[...pages,entries[entries.length-1].id]:pages.slice(0,-1);
    setBusy(true);
    try{
      const batch=await window.harmonyAPI?.refListRecentProjects?.(trail[trail.length-1]);
      if(token!==generation.current)return;
      if(!batch?.length || batch[0].id===entries[0].id){
        setLast(true);
        notify('Nenhum outro projeto com referências');
        return;
      }
      setPages(trail);
      setLast(false);
      setEntries(batch);
    }catch{
      if(token===generation.current)notify('Não foi possível carregar os projetos');
    }finally{if(token===generation.current)setBusy(false)}
  }

  async function onChoose(id:string, mode:'open'|'merge') {
    if (busy) return;
    const token = generation.current;
    const active = ()=>generation.current===token && board.boardVersion.current===version;
    setBusy(true);
    try {
      const source = await window.harmonyAPI?.refLoadRecentProject?.(id);
      if (!active()) return;
      if (!source) throw Error();
      const {items,groups} = cloneBoard(source);
      if (!items.length) throw Error();
      if (mode==='open' && (current.current.items!==board.items || current.current.groups!==board.groups)) {
        notify('O quadro mudou. Escolha as referências novamente.');
        return;
      }
      if(mode==='open' && board.items.length){
        setPreview({items,groups,grayscale:!!source.grayscale,name:entries.find(e=>e.id===id)?.name??'Referências'});
        return;
      }
      pending.current=items[0].id;
      if (mode==='open') {
        reset();
        board.setGroups(groups);
        board.setItems(items);
        board.setGrayscaleBoard(Boolean(source.grayscale));
      } else {
        board.setGroups(previous=>[...previous,...groups]);
        board.setItems(previous=>appendBoard(previous,items));
      }
      notify(mode==='open'?'Referências abertas':'Referências importadas');
    } catch {
      if(active()) notify('Não foi possível ler as referências deste projeto');
    } finally {
      if(active()) setBusy(false);
    }
  }
  async function previewFile(file:File){
    if(busy)return;
    const token=generation.current;
    const active=()=>token===generation.current && board.boardVersion.current===version;
    setBusy(true);
    try{
      const {items,groups}=await readBoardFile(file,readPureRef);
      if(!active())return;
      if(!items.length)return notify('Nenhuma referência encontrada no arquivo');
      setPreview({name:file.name,items,groups,grayscale:false});
    }catch{
      if(active())notify('Não foi possível abrir as referências deste arquivo');
    }finally{if(active())setBusy(false)}
  }
  function mergePreview(){
    if(!preview||board.boardVersion.current!==version)return;
    pending.current=preview.items[0].id;
    board.setGroups(prev=>[...prev,...preview.groups]);
    board.setItems(prev=>appendBoard(prev,preview.items));
    setPreview(null);
    notify('Referências importadas');
  }
  return {entries,busy,listing,failed,refresh,page,previewFile,previous:pages.length>0,next:!last&&entries.length>=3,empty,onChoose,preview,mergePreview,close:()=>setPreview(null)};
}
