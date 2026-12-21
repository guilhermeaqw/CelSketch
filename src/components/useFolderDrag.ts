import {useEffect, useRef, useState, type PointerEvent as ReactPointer} from 'react';
import type {Client,FolderPlacement} from './clientLibrary';

export function useFolderDrag(byId: Map<string, Client>, reveal:(id:string)=>void,
  move:(id:string,parentId:string,placement?:FolderPlacement)=>void) {
  const cleanup=useRef<()=>void>(()=>{});
  const suppressed=useRef(false);
  const [dragging,setDragging]=useState(false);
  useEffect(()=>()=>cleanup.current(),[]);

  function start(e:ReactPointer<HTMLButtonElement>,id:string) {
    if(!e.isPrimary || e.button!==0 || !byId.has(id)) return;
    cleanup.current();
    suppressed.current=false;
    const source=e.currentTarget;
    const rail=source.closest<HTMLElement>('.studio-sidebar');
    const {clientX:x,clientY:y,pointerId}=e;
    const ghost=document.createElement('div');
    ghost.className='folder-ghost';
    const controller=new AbortController();
    const options={signal:controller.signal};
    let target:HTMLElement|null=null;
    let timer=0,frame=0,px=x,py=y;
    let drop:{parent:string;placement?:FolderPlacement}|undefined;
    function allowed(parent:string) {
      for(let p=parent;p;p=byId.get(p)?.parentId??'') if(p===id)return false;
      return true;
    }
    function locate(){
      const hit=document.elementFromPoint(px,py);
      const over=hit?.closest<HTMLElement>('.folder-node') ?? hit?.closest<HTMLElement>('[data-folder-parent]') ?? null;
      const dest=over?.dataset.folderParent;
      const rect=over?.classList.contains('folder-node') ? over.getBoundingClientRect() : null;
      const ratio=rect ? (py-rect.top)/rect.height : .5;
      const side=ratio<.27?'before':ratio>.73?'after':undefined;
      const parent=side ? byId.get(dest??'')?.parentId??'' : dest;
      const valid=dest!==undefined && dest!==id && parent!==undefined && allowed(parent) &&
        (side!==undefined || parent!==(byId.get(id)?.parentId??''));
      const mark=valid ? side??'yes' : 'no';
      if(over===target && target?.dataset.folderOver===mark)return;
      target?.removeAttribute('data-folder-over');
      clearTimeout(timer);
      target=over;
      drop=valid?{parent,placement:side?{anchor:dest,side}:undefined}:undefined;
      if(target)target.dataset.folderOver=mark;
      const label=side==='before'?'Acima de':side==='after'?'Abaixo de':'Dentro de';
      ghost.textContent=valid ? (dest ? label+' '+byId.get(dest)?.name : 'Mover para a raiz') : byId.get(id)!.name;
      if(valid && dest && !side)timer=window.setTimeout(()=>reveal(dest),500);
    }
    function scroll(){
      if(!rail)return;
      const rect=rail.getBoundingClientRect();
      if(px>=rect.left && px<=rect.right){
        const before=rail.scrollTop;
        rail.scrollTop+=py<rect.top+28?-8:py>rect.bottom-28?8:0;
        if(before!==rail.scrollTop)locate();
      }
      frame=requestAnimationFrame(scroll);
    }
    function cancel(){
      controller.abort();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      target?.removeAttribute('data-folder-over');
      source.removeAttribute('data-moving');
      ghost.remove();
      if(source.hasPointerCapture(pointerId))source.releasePointerCapture(pointerId);
      setDragging(false);
      cleanup.current=()=>{};
    }
    cleanup.current=cancel;
    window.addEventListener('pointermove',ev=>{
      if(ev.pointerId!==pointerId)return;
      px=ev.clientX;py=ev.clientY;
      if(!suppressed.current){
        if(Math.hypot(px-x,py-y)<6)return;
        suppressed.current=true;
        source.setPointerCapture(pointerId);
        source.dataset.moving='true';
        ghost.textContent=byId.get(id)!.name;
        document.body.append(ghost);
        setDragging(true);
        scroll();
      }
      ghost.style.left=Math.max(4,Math.min(px+12,innerWidth-ghost.offsetWidth-8))+'px';
      ghost.style.top=Math.max(4,Math.min(py+14,innerHeight-40))+'px';
      locate();
    },options);
    window.addEventListener('pointerup',ev=>{
      if(ev.pointerId!==pointerId)return;
      px=ev.clientX;py=ev.clientY;
      if(suppressed.current)locate();
      cancel();
      if(drop)move(id,drop.parent,drop.placement);
    },options);
    window.addEventListener('pointercancel',ev=>{if(ev.pointerId===pointerId)cancel()},options);
    window.addEventListener('blur',cancel,options);
    window.addEventListener('keydown',ev=>{if(ev.key==='Escape')cancel()},options);
  }
  return {start,dragging,suppressed};
}
