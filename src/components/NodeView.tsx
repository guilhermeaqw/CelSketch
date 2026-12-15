import { pushHistory } from '../store/historyBudget';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, Layers, Maximize, Minus, Plus, SlidersHorizontal, X } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { editLayers } from '../store/editLayers';
import { planLayerMove } from '../store/layerMove';
import { makeSnapshot } from '../store/storeHelpers';
import type { DrawingLayer } from '../types/harmony';
import { LayerAdjustments } from './LayerAdjustments';
import './NodeView.css';

type Point = { x:number; y:number };
type Gesture = {
  pointer:number; kind:'pan'|'move'|'wire'; id:string;
  start:Point; origin:Point;
};
const width = 166, height = 80;
const types = {drawing:'Desenho', camera:'Câmera', folder:'Pasta', peg:'Peg'};
const source = (l:DrawingLayer) => l.type==='drawing' && !l.adjustment;
const store = useHarmonyStore.getState;

// Imported layers and older adjustments can share the same coordinates.
function layout(layers:DrawingLayer[]) {
  const occupied = new Map<string, Point>();
  // Keep a sorted index across insertions instead of sorting every prefix.
  const rows: Point[] = [];
  function lowerBound(y:number) {
    let lo=0, hi=rows.length;
    while(lo<hi) {
      const mid=(lo+hi)>>>1;
      if(rows[mid].y<y) lo=mid+1;
      else hi=mid;
    }
    return lo;
  }
  for (const l of layers) {
    const x = l.nodeX ?? 120;
    let y = l.nodeY ?? 110;
    for(let i=lowerBound(y-height-18); i<rows.length && rows[i].y<y+height+18; i++) {
      const p=rows[i];
      if(Math.abs(x-p.x)<width+20 && Math.abs(y-p.y)<height+18) y=p.y+height+28;
    }
    const point={x,y};
    rows.splice(lowerBound(y),0,point);
    occupied.set(l.id,point);
  }
  return occupied;
}

export function NodeView({close}:{close:()=>void}) {
  const layers = useHarmonyStore(s=>s.layers);
  const activeId = useHarmonyStore(s=>s.activeLayerId);
  const active = layers.find(l=>l.id===activeId);
  const dialog = useRef<HTMLDialogElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture|null>(null);
  const [adjust,setAdjust] = useState('');
  const [view,setView] = useState({x:0,y:0,z:1});
  const [preview,setPreview] = useState<(Point & {id:string; wire:boolean}) | null>(null);
  const positions = useMemo(()=>layout(layers),[layers]);
  const point = (id:string) => preview && !preview.wire && preview.id===id ? preview : positions.get(id)!;
  const xs = layers.map(l=>point(l.id).x);
  const ys = layers.map(l=>point(l.id).y);
  const left = xs.length ? Math.min(...xs) : 0;
  const top = ys.length ? Math.min(...ys) : 0;
  const right = (xs.length ? Math.max(...xs) : 0)+width;
  const output = {x:(left+right)/2,y:(ys.length ? Math.max(...ys) : 0)+height+132};

  function fit() {
    const el = board.current!;
    const h = output.y+46-top;
    const z = Math.max(.05,Math.min(1.25,(el.clientWidth-70)/(right-left),(el.clientHeight-70)/h));
    setView({x:el.clientWidth/2-output.x*z,y:el.clientHeight/2-(top+h/2)*z,z});
  }
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useLayoutEffect(()=>{ fit(); },[layers.length]);

  function zoom(factor:number,x=board.current!.clientWidth/2,y=board.current!.clientHeight/2) {
    if (gesture.current) return;
    setView(v=>{
      const z=Math.max(.05,Math.min(3,v.z*factor));
      return {x:x-(x-v.x)*z/v.z,y:y-(y-v.y)*z/v.z,z};
    });
  }
  function begin(e:PointerEvent,kind:Gesture['kind'],id='') {
    if (gesture.current || (e.button!==0 && e.button!==1)) return;
    e.stopPropagation();
    if (e.button===1) kind='pan';
    if (kind==='move') store().setActiveLayer(id);
    board.current!.setPointerCapture(e.pointerId);
    gesture.current={kind,id,pointer:e.pointerId,start:{x:e.clientX,y:e.clientY},
      origin:kind==='pan'?view:point(id)};
  }
  function drag(e:PointerEvent,finish=false) {
    const g=gesture.current;
    if (!g || g.pointer!==e.pointerId) return;
    const dx=e.clientX-g.start.x, dy=e.clientY-g.start.y;
    if (g.kind==='pan') {
      setView({...view,x:g.origin.x+dx,y:g.origin.y+dy});
    } else if (g.kind==='wire') {
      const rect=board.current!.getBoundingClientRect();
      if (finish) {
        const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-mask-target]')?.dataset.maskTarget;
        if (dest && dest!==g.id && layers.some(l=>l.id===dest && l.type==='drawing')) {
          editLayers([dest],{maskLayerId:g.id});
          store().setActiveLayer(dest);
        }
      } else setPreview({id:g.id,wire:true,x:(e.clientX-rect.left-view.x)/view.z,y:(e.clientY-rect.top-view.y)/view.z});
    } else {
      const x=g.origin.x+dx/view.z, y=g.origin.y+dy/view.z;
      if (!finish) setPreview({id:g.id,wire:false,x,y});
      else if (Math.hypot(dx,dy)>2) {
        store().pushUndoSnapshot();
        store().updateNodePosition(g.id,x,y);
      }
    }
    if (finish) cancel();
  }
  function cancel() {
    gesture.current=null;
    setPreview(null);
  }
  const siblings=layers.filter(l=>(l.parentId??null)===(active?.parentId??null));
  const index=siblings.findIndex(l=>l.id===activeId);
  function reorder(delta:number) {
    const target=siblings[index+delta];
    if (!target) return;
    useHarmonyStore.setState(s=>{
      const plan=planLayerMove(s.layers,[activeId],{id:target.id,edge:delta<0?'before':'after'});
      return plan ? {layers:plan.layers,selectedLayerIds:[activeId],isDirty:true,
        undoStack:pushHistory(s.undoStack, makeSnapshot(s)),redoStack:[]} : s;
    });
  }
  function wire(from:Point,to:Point) {
    const bend=Math.max(44,Math.abs(to.x-from.x)/2);
    return 'M '+from.x+' '+from.y+' C '+(from.x+bend)+' '+from.y+' '+(to.x-bend)+' '+to.y+' '+to.x+' '+to.y;
  }
  function outlet(id:string) {
    const p=point(id);
    return {x:p.x+width,y:p.y+56};
  }

  return createPortal(<dialog ref={dialog} className="nv" aria-label="Composição"
    onCancel={e=>{e.preventDefault(); if(gesture.current) cancel(); else close();}}
    onKeyDown={e=>e.stopPropagation()} onKeyUp={e=>e.stopPropagation()}>
    <header>
      <Layers size={18}/><strong>Composição</strong>
      <button onClick={()=>store().addLayer()}><Plus/>Camada</button>
      <button onClick={()=>setAdjust(store().addAdjustmentLayer()??'')}><SlidersHorizontal/>Novo ajuste</button>
      <span className="nv-space"/>
      <button aria-label="Diminuir zoom" onClick={()=>zoom(.8)}><Minus/></button>
      <button onClick={()=>zoom(1/view.z)} title="Zoom de 100%">{Math.round(view.z*100)}%</button>
      <button aria-label="Aumentar zoom" onClick={()=>zoom(1.25)}><Plus/></button>
      <button title="Enquadrar tudo" aria-label="Enquadrar tudo" onClick={fit}><Maximize/></button>
      <button aria-label="Fechar" onClick={close}><X/></button>
    </header>
    <div ref={board} className="nv-board" style={{backgroundPosition:view.x+'px '+view.y+'px',backgroundSize:24*view.z+'px '+24*view.z+'px'}}
      onWheel={e=>{
        const r=e.currentTarget.getBoundingClientRect();
        zoom(Math.exp(-e.deltaY*.0015),e.clientX-r.left,e.clientY-r.top);
      }}
      onPointerDown={e=>begin(e,'pan')} onPointerMove={e=>drag(e)} onPointerUp={e=>drag(e,true)}
      onLostPointerCapture={cancel} onPointerCancel={cancel}>
      <div className="nv-world" style={{transform:'translate('+view.x+'px,'+view.y+'px) scale('+view.z+')'}}>
        <svg width="1" height="1" aria-hidden="true">
          {layers.map((l,i)=>{
            const {x,y}=point(l.id);
            const end=output.x+140*((i+1)/(layers.length+1)-.5);
            return <g key={l.id}>
              {l.type==='drawing' && <path stroke={l.tagColor} opacity={l.visible ? .8 : .2}
                d={`M ${x+width/2} ${y+height} C ${x+width/2} ${output.y-60} ${end} ${output.y-80} ${end} ${output.y}`}/>}
              {l.maskLayerId && positions.has(l.maskLayerId) && <path className="nv-wire" d={wire(outlet(l.maskLayerId),{x,y:y+56})}/>}
            </g>;
          })}
          {preview?.wire && <path className="nv-wire" strokeDasharray="6 4" d={wire(outlet(preview.id),preview)}/>}
        </svg>
        {layers.map((l,i)=>{
          const {x,y}=point(l.id);
          return <div key={l.id} className="nv-node" data-active={l.id===activeId}
            data-mask-target={l.type==='drawing'?l.id:undefined}
            data-ready={!!preview?.wire && preview.id!==l.id && l.type==='drawing'}
            style={{left:x,top:y,width,height,borderTopColor:l.tagColor}}
            onPointerDown={e=>begin(e,'move',l.id)}>
            <div><small>{i+1}</small><b title={l.name}>{l.name}</b>
              <button aria-label={(l.visible?'Ocultar ':'Mostrar ')+l.name} onPointerDown={e=>e.stopPropagation()}
                onClick={()=>editLayers([l.id],{visible:!l.visible})}>{l.visible?<Eye/>:<EyeOff/>}</button>
            </div>
            <div><span>{l.adjustment?'Ajuste':types[l.type]}</span>{Math.round(l.opacity*100)}%</div>
            {l.type==='drawing' && <i title="Entrada de máscara" className="nv-in"/>}
            {source(l) && <i title="Arraste para mascarar outra camada" className="nv-out" onPointerDown={e=>begin(e,'wire',l.id)}/>}
          </div>;
        })}
        <div className="nv-result" style={{left:output.x-width/2,top:output.y}}>Composição final</div>
      </div>
    </div>
    <aside>
      <label>Camada ativa<select value={activeId} onChange={e=>store().setActiveLayer(e.target.value)}>
        {layers.map((l,i)=><option key={l.id} value={l.id}>{i+1} · {l.name}</option>)}
      </select></label>
      {active && <>
        <div><button disabled={index<=0} onClick={()=>reorder(-1)}>↑ Subir</button>
          <button disabled={index>=siblings.length-1} onClick={()=>reorder(1)}>↓ Descer</button></div>
        <label>Nome<input key={active.id+active.name} defaultValue={active.name}
          onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
          onBlur={e=>{
            const name=e.target.value.trim();
            if(name && name!==active.name){store().pushUndoSnapshot();store().renameLayer(active.id,name);}
            else e.target.value=active.name;
          }}/></label>
        <button onClick={()=>editLayers([activeId],{visible:!active.visible})}>{active.visible?<Eye/>:<EyeOff/>}{active.visible?'Ocultar':'Mostrar'}</button>
        {active.type==='drawing' && <>
          <label>Opacidade (%)<input type="number" min="0" max="100" key={active.id+':'+active.opacity}
            defaultValue={Math.round(active.opacity*100)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
            onBlur={e=>{
              const n=e.target.valueAsNumber;
              if(Number.isFinite(n) && n>=0 && n<=100 && n!==Math.round(active.opacity*100))editLayers([activeId],{opacity:n/100});
              else e.target.value=String(Math.round(active.opacity*100));
            }}/></label>
          <label>Máscara de alfa<select value={active.maskLayerId??''} onChange={e=>editLayers([activeId],{maskLayerId:e.target.value||undefined})}>
            <option value="">Nenhuma</option>
            {layers.filter(l=>source(l)&&l.id!==activeId).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
          </select></label>
          <button disabled={active.locked} onClick={()=>setAdjust(activeId)}><SlidersHorizontal/>{active.adjustment?'Editar ajuste':'Ajustes da camada'}</button>
        </>}
      </>}
    </aside>
    <footer>Arraste o fundo para navegar · Role para ampliar · Arraste a saída roxa de um desenho até a camada que receberá a máscara.</footer>
    {adjust && <LayerAdjustments key={adjust} id={adjust} close={()=>setAdjust('')}/>}
  </dialog>,document.body);
}
