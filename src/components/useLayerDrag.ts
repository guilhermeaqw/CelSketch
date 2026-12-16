import { pushHistory } from '../store/historyBudget';
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointer } from 'react';
import { layerBlock, layerDestination, planLayerMove } from '../store/layerMove';
import { makeSnapshot } from '../store/storeHelpers';
import { useHarmonyStore } from '../store/useHarmonyStore';
import './LayerDrag.css';

export function useLayerDrag() {
  const cleanup = useRef<()=>void>();
  useEffect(()=>()=>cleanup.current?.(),[]);
  return useCallback((e:ReactPointer<HTMLDivElement>)=>{
    if (e.button!==0 || !e.isPrimary || cleanup.current) return;
    const node=e.currentTarget;
    const control=(e.target as Element).closest('button,input,select,textarea');
    if(control && !control.matches('.layer-name,.layer-preview'))return;
    const list=node.closest<HTMLElement>('[data-layer-list]');
    const id=node.dataset.moveLayer;
    if (!list || !id) return;
    const {layers,selectedLayerIds,activeLayerId,activeSceneId}=useHarmonyStore.getState();
    const source=layers.find(l=>l.id===id);
    if(!source)return;
    const selection=new Set([...selectedLayerIds,activeLayerId]);
    const ids=selection.has(id)?[...selection]:[id];

    // Capture on the original button so a pen tap still selects the row.
    const penTarget=e.pointerType==='pen' ? control ?? node : null;
    try { penTarget?.setPointerCapture(e.pointerId); } catch { /* Window fallback below. */ }
    const badge=document.createElement('div');
    badge.className='layer-drag-badge';
    const initialX=e.clientX,initialY=e.clientY,pointer=e.pointerId;
    let x=initialX,y=initialY,dragging=false,raf=0;
    let plan:ReturnType<typeof planLayerMove>=null;
    let marked:HTMLElement|undefined;
    let lastKey='';
    const rowNodes=()=>Array.from(list!.querySelectorAll<HTMLElement>('[data-move-layer]'));
    function preview(){
      const area=list!.getBoundingClientRect();
      const rows=rowNodes();
      const hit=document.elementFromPoint(x,y);
      let row=hit?.closest<HTMLElement>('[data-move-layer]');
      if(!row && hit && list!.contains(hit) && rows.length){
        const last=rows[rows.length-1], r=last.getBoundingClientRect();
        if(y>=r.bottom && x>=r.left && x<=r.right)row=last;
      }
      if (!row || !list!.contains(row)) row=null;
      const bounds=row?.getBoundingClientRect();
      const target=layers.find(l=>l.id===row?.dataset.moveLayer);
      const drop=target && bounds ? layerDestination(layers,target.id,(y-bounds.top)/bounds.height,
        !!target.parentId && (x<bounds.left+48 || y>bounds.bottom)) : null;
      const key=drop?drop.id+drop.edge:'outside';
      if(lastKey!==key || (marked && !marked.isConnected)){
        lastKey=key;
        if(marked)delete marked.dataset.dropEdge;
        plan=drop?planLayerMove(layers,ids,drop):null;
        marked=rows.find(n=>n.dataset.moveLayer===plan?.marker.id);
        if(marked && plan)marked.dataset.dropEdge=plan.marker.edge;
        const name=ids.length>1?ids.length+' camadas':source!.name;
        const folder=layers.find(l=>l.id===plan?.parentId);
        const exiting = ids.some(key=>layers.find(l=>l.id===key)?.parentId) && !folder;
        const prefix = drop?.edge==='before'?'Acima':'Abaixo';
        const label = drop?.edge==='inside'?'Dentro de '+folder?.name:
          exiting?'Fora da pasta':prefix+(folder?' em '+folder.name:'');
        badge.textContent=plan?name+' · '+label:'Solte para cancelar';
        badge.dataset.valid=String(!!plan);
      }
      const left = x+badge.offsetWidth+18<innerWidth ? x+14 : area.left-badge.offsetWidth-8;
      badge.style.left=Math.max(4,left)+'px';
      badge.style.top=(y>innerHeight-55?y-42:y+15)+'px';
      if(!raf && x>=area.left && x<=area.right && y>=area.top && y<=area.bottom){
        const speed=y<area.top+25?-7:y>area.bottom-25?7:0;
        if(speed)raf=requestAnimationFrame(()=>{
          raf=0;
          const prev=list!.scrollTop;
          list!.scrollTop+=speed;
          if(list!.scrollTop!==prev)preview();
        });
      }
    }
    function move(ev:PointerEvent){
      if(ev.pointerId!==pointer)return;
      x=ev.clientX;y=ev.clientY;
      if(!dragging){
        if(Math.hypot(x-initialX,y-initialY)<(penTarget?3:5))return;
        dragging=true;
        const {moving}=layerBlock(layers,ids);
        document.body.append(badge);
        list!.dataset.layerDragging='true';
        for(const n of rowNodes()){
          if(moving.has(n.dataset.moveLayer!))n.dataset.moving='true';
        }
        try { if(!penTarget)list!.setPointerCapture(pointer); } catch { /* Window listeners still handle release. */ }
      }
      ev.preventDefault();
      ev.stopPropagation();
      preview();
    }
    function finish(ev:PointerEvent){
      if(ev.pointerId!==pointer)return;
      if(dragging && ev.type==='pointerup'){
        // Some pen drivers emit click on the source after a drag.
        const ignoreClick=(event:MouseEvent)=>{
          if(list!.contains(event.target as Node)){event.preventDefault();event.stopPropagation();}
        };
        window.addEventListener('click',ignoreClick,true);
        window.setTimeout(()=>window.removeEventListener('click',ignoreClick,true),0);
        x=ev.clientX;y=ev.clientY;
        preview();
        if(plan){
          const result=plan;
          useHarmonyStore.setState(s=>{
            if(s.layers!==layers || s.activeSceneId!==activeSceneId)return s;
            return {layers:result.layers,activeLayerId:ids.includes(activeLayerId)?activeLayerId:id,
              selectedLayerIds:ids,undoStack:pushHistory(s.undoStack, makeSnapshot(s)),redoStack:[],isDirty:true};
          });
        }
      }
      cancel();
    }
    function key(ev:KeyboardEvent){
      if(ev.key==='Escape' && dragging){ev.preventDefault();ev.stopPropagation();cancel();}
    }
    function cancel(){
      penTarget?.removeEventListener('lostpointercapture',lostCapture);
      const owner=penTarget ?? list!;
      if(owner.hasPointerCapture(pointer))owner.releasePointerCapture(pointer);
      cancelAnimationFrame(raf);
      badge.remove();
      if(marked)delete marked.dataset.dropEdge;
      if (dragging) {
        delete list!.dataset.layerDragging;
        for(const n of rowNodes())delete n.dataset.moving;
      }
      window.removeEventListener('pointermove',move,true);
      window.removeEventListener('pointerup',finish,true);
      window.removeEventListener('pointercancel',finish,true);
      window.removeEventListener('blur',cancel);
      window.removeEventListener('keydown',key,true);
      cleanup.current=undefined;
    }
    function lostCapture(event:Event){
      if(event.target===penTarget && (event as PointerEvent).pointerId===pointer)cancel();
    }
    penTarget?.addEventListener('lostpointercapture',lostCapture);
    cleanup.current=cancel;
    window.addEventListener('pointermove',move,true);
    window.addEventListener('pointerup',finish,true);
    window.addEventListener('pointercancel',finish,true);
    window.addEventListener('blur',cancel);
    window.addEventListener('keydown',key,true);
  }, []);
}
