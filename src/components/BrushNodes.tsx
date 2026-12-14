import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Link2, RotateCcw, Workflow, X } from 'lucide-react';
import { useOutputs, type Source, usePressureCurve } from '../store/pressureCurves';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { preference, remember } from '../store/illustration';
import { brushLabel } from '../utils/brushCatalog';
import type { BrushPresetId, Point } from '../types/harmony';
import { CurveEditor } from './CurveEditor';
import { BrushStrokeThumbnail } from './rightpanel/BrushGalleryTab';
import './BrushNodes.css';

const key='brushNodes.positions.v1';
const initial=[{x:22,y:185},{x:245,y:22},{x:245,y:263},{x:574,y:157}];
const widths=[148,244,244,230];
function load(){
  const positions=preference(key,initial);
  return Array.isArray(positions)&&positions.length===4&&positions.every((p,i)=>p&&
    Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x+widths[i]<=830&&p.y<=320)?positions:initial;
}
function wire(a:Point,b:Point){
  const reach=Math.max(52,Math.abs(b.x-a.x)/2);
  return 'M'+a.x+' '+a.y+' C'+(a.x+reach)+' '+a.y+' '+(b.x-reach)+' '+b.y+' '+b.x+' '+b.y;
}
export default function BrushNodes({preset,erase,close}:{preset:BrushPresetId;erase:boolean;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [pos,setPos]=useState(load);
  const drag=useRef<{id:number;start:Point;points:Point[]}>();
  const {linked,toggleLink}=usePressureCurve(preset,erase,true);
  const size=useHarmonyStore(s=>erase?s.eraserSize:s.brushSize);
  const opacity=useHarmonyStore(s=>erase?s.eraserOpacity:s.brushOpacity);
  const min=useHarmonyStore(s=>erase?s.eraserMinSize:s.brushMinSize);
  const tool=useHarmonyStore(s=>s.activeTool);
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  const {outputs,connect}=useOutputs(preset,erase);
  const [source,pick]=useState<Source|null>(null);
  const names=['Pressão','Tamanho','Opacidade'];
  const links=[[0,1],[linked?1:0,2],[outputs[0],3],[outputs[1],3]];
  return createPortal(<dialog ref={dialog} className="brush-nodes" aria-label="Nós do pincel"
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'&&source!==null){e.preventDefault();pick(null)}}} onCancel={e=>{e.preventDefault();close()}}>
    <header><Workflow size={18}/><strong>{erase?'Borracha':brushLabel(preset)}</strong>
      {source!==null?<button onClick={()=>pick(null)}>{names[source]} → escolha uma entrada · Cancelar</button>:<span>Conecte uma saída ao Resultado</span>}
      <button title="Restaurar posições" onClick={()=>{setPos(initial);remember(key,initial)}}><RotateCcw size={15}/></button>
      <button title="Voltar ao editor comum" onClick={close}><X size={17}/></button>
    </header>
    <div className="node-scroll"><div className="node-board">
      <svg width="830" height="540" aria-hidden>{links.map(([a,b],i)=>
        <path key={i} d={wire({x:pos[a].x+widths[a],y:pos[a].y+19},
          {x:pos[b].x,y:pos[b].y+(i===3?88:i===2?58:19)})} fill="none" stroke={i%2?'#a289fa':'var(--accent-blue)'} strokeWidth={2}/>
      )}</svg>
      {['Pressão','Tamanho','Opacidade','Resultado'].map((title,i)=>
        <section key={title} data-node={i} style={{left:pos[i].x,top:pos[i].y,width:widths[i]}}>
          <header onPointerDown={e=>{
            if(e.button!==0||drag.current)return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current={id:e.pointerId,start:{x:e.clientX,y:e.clientY},points:pos};
          }} onPointerMove={e=>{
            const d=drag.current;
            if(!d||d.id!==e.pointerId)return;
            setPos(d.points.map((p,j)=>i!==j?p:{
              x:Math.max(0,Math.min(830-widths[i],p.x+e.clientX-d.start.x)),
              y:Math.max(0,Math.min(300,p.y+e.clientY-d.start.y))}));
          }} onPointerUp={e=>{
            if(drag.current?.id===e.pointerId){remember(key,pos);drag.current=undefined}
          }} onLostPointerCapture={()=>{if(drag.current)setPos(drag.current.points);drag.current=undefined}}>
            <GripVertical size={14}/>{title}
          </header>
          {i<3&&<button className="jack out" data-source={i} aria-pressed={source===i}
            title={'Conectar '+title} onClick={()=>pick(source===i?null:i as Source)}/>}
          {i===0&&<div className="node-ramp">0 <span/> 100%</div>}
          {i===1&&<CurveEditor preset={preset} erase={erase} alpha={false}/>}
          {i===2&&<>
            <CurveEditor preset={preset} erase={erase} alpha/>
            {!linked&&<button className="node-link" onClick={toggleLink}><Link2 size={14}/>Usar curva de tamanho</button>}
          </>}
          {i===3&&<>
            {([0,1] as const).map(channel=><div className="route" key={channel}>
              <button className="jack" data-channel={channel} disabled={source===null}
                title={'Enviar para '+names[channel+1]} onClick={()=>{if(source!==null)connect(channel,source);pick(null)}}/>
              {names[channel+1]}
              <select aria-label={'Entrada de '+names[channel+1]} value={outputs[channel]}
                onChange={e=>{connect(channel,Number(e.target.value) as Source);pick(null)}}>
                {names.map((n,k)=><option key={k} value={k}>{k===0?'Pressão direta':n}</option>)}
              </select>
            </div>)}
            <BrushStrokeThumbnail preset={preset} tool={erase?'eraser':tool==='pencil'?'pencil':'brush'}
              size={Math.min(28,size)} opacity={opacity} minRatio={min/100} color="#202128"/>
            <small>{size} px · {Math.round(opacity*100)}%{size>28?' · reduzido':''}</small>
          </>}
        </section>)}
    </div></div>
  </dialog>,document.body);
}
