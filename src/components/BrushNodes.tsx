import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Link2, RotateCcw, Workflow, X } from 'lucide-react';
import { useMix, useOutputs, type Source, usePressureCurve } from '../store/pressureCurves';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { preference, remember } from '../store/illustration';
import { brushLabel } from '../utils/brushCatalog';
import type { BrushPresetId, Point } from '../types/harmony';
import { CurveEditor } from './CurveEditor';
import { BrushStrokeThumbnail } from './rightpanel/BrushGalleryTab';
import './BrushNodes.css';

const key='brushNodes.positions.v1';
const initial=[{x:22,y:185},{x:245,y:22},{x:245,y:263},{x:574,y:120},{x:574,y:343}];
const widths=[148,244,244,230,230];
function load(){
  const positions=preference(key,initial);
  if(Array.isArray(positions)&&positions.length===4){
    if(positions.every((p,i)=>p?.x===initial[i].x&&p?.y===(i===3?157:initial[i].y)))return initial;
    const free=[initial[4],{x:15,y:350},{x:15,y:10},{x:580,y:10}].find(q=>
      positions.every((p,i)=>p&&(p.x+widths[i]<q.x||p.x>q.x+230||p.y+[80,210,240,190][i]<q.y||p.y>q.y+158)));
    if(!free)return initial;
    positions.push(free);
  }
  return Array.isArray(positions)&&positions.length===5&&positions.every((p,i)=>p&&
    Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x+widths[i]<=830&&p.y<=(i===4?360:320))?positions:initial;
}
function wire(a:Point,b:Point){
  if(a.x>b.x && a.y-b.y>130){
    const y=a.y-39;
    return 'M'+a.x+' '+a.y+' q20 0 20 -16 V'+(y+12)+' q0 -12 -12 -12 H'+(b.x-10)+' q-12 0 -12 -12 V'+(b.y+12)+' q0 -12 22 -12';
  }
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
  const {mix,change}=useMix(preset,erase);
  const names=['Pressão','Tamanho','Opacidade','Mistura'];
  const index=(n:Source)=>n===3?4:n;
  const links=[[0,1],[linked?1:0,2],[index(outputs[0]),3],[index(outputs[1]),3],[mix.a,4],[mix.b,4]];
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
          {x:pos[b].x,y:pos[b].y+(i>=2?(i%2?88:58):19)})} fill="none" stroke={i%2?'#a289fa':'var(--accent-blue)'} strokeWidth={2}/>
      )}</svg>
      {['Pressão','Tamanho','Opacidade','Resultado','Mistura'].map((title,i)=>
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
              y:Math.max(0,Math.min(i===4?360:300,p.y+e.clientY-d.start.y))}));
          }} onPointerUp={e=>{
            if(drag.current?.id===e.pointerId){remember(key,pos);drag.current=undefined}
          }} onLostPointerCapture={()=>{if(drag.current)setPos(drag.current.points);drag.current=undefined}}>
            <GripVertical size={14}/>{title}
          </header>
          {i!==3&&<button className="jack out" data-source={Math.min(i,3)} aria-pressed={source===Math.min(i,3)}
            title={'Conectar '+title} onClick={()=>pick(source===Math.min(i,3)?null:Math.min(i,3) as Source)}/>}
          {i===0&&<div className="node-ramp">0 <span/> 100%</div>}
          {i===1&&<CurveEditor preset={preset} erase={erase} alpha={false}/>}
          {i===2&&<>
            <CurveEditor preset={preset} erase={erase} alpha/>
            {!linked&&<button className="node-link" onClick={toggleLink}><Link2 size={14}/>Usar curva de tamanho</button>}
          </>}
          {i===4&&<>
            {(['a','b'] as const).map((port,k)=><div className="route" key={port}>
              <button className="jack" data-channel={k} disabled={source===null||source===3}
                title={'Entrada '+port.toUpperCase()} onClick={()=>{
                  if(source!==null&&source!==3)change({[port]:source});
                  pick(null);
                }}/>
              {port.toUpperCase()}
              <select aria-label={'Mistura '+port.toUpperCase()} value={mix[port]}
                onChange={e=>{change({[port]:Number(e.target.value)});pick(null)}}>
                {names.slice(0,3).map((n,k)=><option key={k} value={k}>{k===0?'Pressão direta':n}</option>)}
              </select>
            </div>)}
            <label className="route">A {100-mix.percent}%
              <input type="range" aria-label="Peso de B" style={{width:95}} value={mix.percent}
                onChange={e=>change({percent:e.target.valueAsNumber})}/>
              B {mix.percent}%
            </label>
            <div className="mix-note">Opacidade original usa pressão linear.</div>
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
