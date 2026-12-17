import { pushHistory } from '../store/historyBudget';
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointer } from 'react';
import { layerBlock, layerDestination, planLayerMove } from '../store/layerMove';
import { makeSnapshot } from '../store/storeHelpers';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { endLayerRowMove } from './useLayerRow';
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
    let x=initialX,y=initialY,dragging=false;
    let raf:number | null=null;
    let scrollSpeed=0;
    let moved=false;
    const byId=new Map<string,typeof source>();
    let startedInFolder=false;
    let plan:ReturnType<typeof planLayerMove>=null;
    let marked:HTMLElement|undefined;
    let lastKey='';
    const rowNodes=()=>Array.from(list!.querySelectorAll<HTMLElement>('[data-move-layer]:not([hidden])'));
    function edgeSpeed(area:DOMRect){
      if(x<area.left || x>area.right || y<area.top || y>area.bottom)return 0;
      return y<area.top+25?-7:y>area.bottom-25?7:0;
    }
    function schedulePreview(){
      if(raf!==null)return;
      raf=requestAnimationFrame(()=>{
        raf=null;
        const area=list!.getBoundingClientRect();
        if(scrollSpeed && edgeSpeed(area)===scrollSpeed){
          const prev=list!.scrollTop;
          list!.scrollTop+=scrollSpeed;
          if(list!.scrollTop===prev && !moved)return;
        }
        moved=false;
        preview(area);
      });
    }
    function preview(area=list!.getBoundingClientRect()){
      const hit=document.elementFromPoint(x,y);
      let row=hit?.closest<HTMLElement>('[data-move-layer]');
      if(!row && hit && list!.contains(hit)){
        const rows=rowNodes();
        const last=rows[rows.length-1], r=last?.getBoundingClientRect();
        if(r && y>=r.bottom && x>=r.left && x<=r.right)row=last;
      }
      if (!row || !list!.contains(row)) row=null;
      const bounds=row?.getBoundingClientRect();
      const target=row && byId.get(row.dataset.moveLayer!);
      const drop=target && bounds ? layerDestination([target],target.id,(y-bounds.top)/bounds.height,
        !!target.parentId && (x<bounds.left+48 || y>bounds.bottom)) : null;
      const key=drop?drop.id+drop.edge:'outside';
      if(lastKey!==key || (marked && !marked.isConnected)){
        lastKey=key;
        if(marked)delete marked.dataset.dropEdge;
        plan=drop?planLayerMove(layers,ids,drop):null;
        const markerId=plan?.marker.id;
        marked=markerId && row?.dataset.moveLayer===markerId ? row :
          markerId ? rowNodes().find(n=>n.dataset.moveLayer===markerId) : undefined;
        if(marked && plan)marked.dataset.dropEdge=plan.marker.edge;
        const name=ids.length>1?ids.length+' camadas':source!.name;
        const folder=plan?.parentId ? byId.get(plan.parentId) : undefined;
        const exiting = startedInFolder && !folder;
        const prefix = drop?.edge==='before'?'Acima':'Abaixo';
        const label = drop?.edge==='inside'?'Dentro de '+folder?.name:
          exiting?'Fora da pasta':prefix+(folder?' em '+folder.name:'');
        badge.textContent=plan?name+' · '+label:'Solte para cancelar';
        badge.dataset.valid=String(!!plan);
      }
      const width=badge.offsetWidth;
      const left = x+width+18<innerWidth ? x+14 : area.left-width-8;
      badge.style.left=Math.max(4,left)+'px';
      badge.style.top=(y>innerHeight-55?y-42:y+15)+'px';
      scrollSpeed=edgeSpeed(area);
      if(scrollSpeed)schedulePreview();
    }
    function move(ev:PointerEvent){
      if(ev.pointerId!==pointer)return;
      x=ev.clientX;y=ev.clientY;
      if(!dragging){
        if(Math.hypot(x-initialX,y-initialY)<(penTarget?3:5))return;
        dragging=true;
        for(const layer of layers)if(!byId.has(layer.id))byId.set(layer.id,layer);
        startedInFolder=ids.some(key=>byId.get(key)?.parentId);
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
      // Release resolves the final position even before this frame runs.
      moved=true;
      schedulePreview();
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
      if(raf!==null)cancelAnimationFrame(raf);
      badge.remove();
      if(marked)delete marked.dataset.dropEdge;
      if (dragging) {
        delete list!.dataset.layerDragging;
        for (const row of rowNodes()) {
          if (row.dataset.moving) endLayerRowMove(row);
        }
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
