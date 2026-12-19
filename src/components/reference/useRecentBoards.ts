import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { appendBoard, cloneBoard } from './importBoard';
import type { useReferenceBoardSync } from './useReferenceBoardSync';

type Board = ReturnType<typeof useReferenceBoardSync>;
type Entry = { id:string; name:string; count:number };

export function useRecentBoards(board:Board, visible:boolean, fit:()=>void,
  reset:()=>void, notify:(message:string)=>void) {
  const [entries,setEntries] = useState<Entry[]>([]);
  const [busy,setBusy] = useState(false);
  const generation = useRef(0);
  const pending = useRef('');
  const current = useRef(board);
  current.current = board;
  const version = board.boardVersion.current;

  useEffect(()=>{
    const api = window.harmonyAPI;
    const token = ++generation.current;
    setBusy(false);
    setEntries([]);
    if (visible && api?.refListRecentProjects) {
      api.refListRecentProjects().then(list=>{
        if (generation.current===token) setEntries(list);
      }).catch(()=>{if(generation.current===token) notify('Não foi possível listar referências recentes');});
    }
    return ()=>{ generation.current++; };
  },[visible,version]);

  useLayoutEffect(()=>{
    if (!pending.current || !board.items.some(i=>i.id===pending.current)) return;
    pending.current='';
    fit();
  },[board.items,fit]);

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
  return {entries,busy,empty:!board.items.length,onChoose};
}
