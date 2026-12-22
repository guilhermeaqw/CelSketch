import { colorLine } from '../store/colorLine';
import { addPostLayer } from '../store/postLayers';
import { EmptyLayers } from './EmptyLayers';
import { useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Paintbrush, SlidersHorizontal, Copy, FolderPlus, FolderMinus, Eye, Lock, Trash2, MoreHorizontal } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { editLayers } from '../store/editLayers';
import type { DrawingLayer } from '../types/harmony';

export const sizes = ['Pequena','Média','Grande'] as const;
export const sizeKey = 'studio.layerThumbnailSize';

export function LayerMenu({adjust, active, selected, size, resize}: {
  adjust:(id:string)=>void; active:DrawingLayer; selected:DrawingLayer[]; size:number; resize:(size:number)=>void
}) {
  const panel = useRef<HTMLDivElement|null>(null);
  const [open,setOpen] = useState(false);
  const actions = useHarmonyStore.getState();
  const bindPanel = useCallback((el: HTMLDivElement | null) => {
    panel.current = el;
    if (!el) return;
    // Populate before native focus handling and the first positioning measurement.
    el.onbeforetoggle = event => {
      if ((event as ToggleEvent).newState === 'open') flushSync(() => setOpen(true));
    };
    el.ontoggle = () => setOpen(el.matches(':popover-open'));
  }, []);
  const close = () => panel.current?.hidePopover();
  const run = (fn:()=>void) => { close(); fn(); };
  return <>
    <button className="icon-btn" title="Opções da camada" aria-label="Opções da camada" aria-expanded={open}
      aria-controls="layer-options" {...{popovertarget:'layer-options'}} onClick={e=>{
        const el = panel.current!;
        if (el.matches(':popover-open')) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const left = e.currentTarget.closest("section")!.getBoundingClientRect().left;
        requestAnimationFrame(()=>{
        el.style.left = Math.max(6,(left > el.offsetWidth+12 ? left-8 : rect.right)-el.offsetWidth)+'px';
        el.style.top = Math.max(6,Math.min(rect.top-24,window.innerHeight-el.offsetHeight-8))+'px';
        });
      }}><MoreHorizontal size={16}/></button>
    <div ref={bindPanel}
      {...{popover:'auto'}} id="layer-options" className="layer-pop" role="group" aria-label="Opções da camada"
      onKeyDown={e=>e.stopPropagation()}>
      <button onClick={()=>run(()=>window.dispatchEvent(new Event('celsketch:layer-graph')))}>Nós de camadas</button>
      <strong>{selected.length > 1 ? selected.length+' camadas' : active.name}</strong>
      <button onClick={()=>run(()=>{
        const id = actions.addAdjustmentLayer();
        if (id) adjust(id);
      })}><SlidersHorizontal/>Nova camada de ajuste</button>
      <button onClick={()=>run(()=>adjust(addPostLayer()))}><SlidersHorizontal/>Pós-produção</button>
      {open && <LayerOptions {...{active, selected, size, resize, adjust, close, run}} />}
    </div>
  </>;
}

function LayerOptions({active, selected, size, resize, adjust, close, run}: Parameters<typeof LayerMenu>[0] & {
  close: () => void; run: (fn: () => void) => void;
}) {
  const actions = useHarmonyStore.getState();
  const layers = actions.layers;
  const folders = layers.filter(l=>l.type==='folder');
  const drawings = layers.filter(l=>l.type==='drawing'&&!l.adjustment);
  const ids = selected.map(l=>l.id);
  const multi = ids.length>1;
  const paint = selected.every(l=>l.type==='drawing');
  const folder = selected.every(l=>l.parentId===active.parentId) ? active.parentId || '' : 'mixed';
  return <>
    {active.type==='drawing' && !multi && <button disabled={active.locked} onClick={()=>run(()=>adjust(active.id))}>
      <SlidersHorizontal/>{active.adjustment ? 'Editar ajuste…' : 'Ajustes da camada…'}
    </button>}
    {!multi && active.type === 'drawing' && !active.adjustment &&
      <button disabled={active.locked} title="Recolorir o quadro atual com a cor atual, preservando o alfa"
        onClick={()=>run(()=>colorLine(active.id))}><Paintbrush/>Line colorida</button>}
    {selected.every(l=>l.type==='drawing'||l.type==='folder') &&
      <button aria-keyshortcuts="Control+g" onClick={()=>run(()=>editLayers(ids,{group:'new'}))}><FolderPlus/>Agrupar · Ctrl+G</button>}
    {paint && <>
      {!!folders.length && <label>Pasta<select value={folder} onChange={e=>run(()=>editLayers(ids,{folderId:e.target.value||null}))}>
        <option value="">Sem pasta</option>{folder==='mixed'&&<option disabled value="mixed">Várias</option>}
        {folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
      </select></label>}
    </>}
    {!multi && active.type==='folder' && <button onClick={()=>run(()=>editLayers(ids,{group:'remove'}))}><FolderMinus/>Desagrupar</button>}
    {!multi && active.type==='folder' &&
      <button onClick={()=>run(()=>actions.duplicateLayer(active.id))}><Copy/>Duplicar pasta</button>}
    {multi ? <>
      <button onClick={()=>run(()=>editLayers(ids,{visible:!selected.every(l=>l.visible)}))}><Eye/>{selected.every(l=>l.visible)?'Ocultar':'Mostrar'} seleção</button>
      <button onClick={()=>run(()=>editLayers(ids,{locked:!selected.every(l=>l.locked)}))}><Lock/>{selected.every(l=>l.locked)?'Desbloquear':'Bloquear'} seleção</button>
    </> : paint && <>
      <button onClick={()=>run(()=>actions.duplicateLayer(active.id))}><Copy/>Duplicar</button>
      <hr/>
      <label>Travar alfa<input type="checkbox" checked={!!active.alphaLock} onChange={()=>actions.toggleLayerAlphaLock(active.id)}/></label>
      <label>Máscara de recorte<input type="checkbox" checked={!!active.clippingMask} onChange={()=>actions.toggleLayerClippingMask(active.id)}/></label>
      <label title="Usa o alfa da camada escolhida, mesmo oculta">Máscara<select value={drawings.some(l=>l.id===active.maskLayerId)?active.maskLayerId:''}
        onChange={e=>editLayers(ids,{maskLayerId:e.target.value||undefined})}>
        <option value="">Nenhuma</option>
        {drawings.filter(l=>l.id!==active.id).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
      </select></label>
    </>}
    <hr/>
    <EmptyLayers close={close}/>
    <label>Miniatura<select value={size} onChange={e=>resize(Number(e.target.value))}>
      {sizes.map((name,i)=><option key={name} value={i}>{name}</option>)}
    </select></label>
    <button className="layer-delete"
      onClick={()=>run(()=>multi?actions.deleteSelectedLayers():actions.deleteLayer(active.id))}><Trash2/>{multi?'Excluir seleção':'Excluir'}</button>
  </>;
}
