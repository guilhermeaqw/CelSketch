import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Settings, Crosshair } from 'lucide-react';
import type { Point, SymmetrySettings } from '../../types/harmony';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { symmetryCenter } from '../../utils/symmetry';
import './SymmetryGuide.css';

type Bounds = Pick<DOMRect,'left'|'top'|'width'|'height'>;
type Props = {
  settings:SymmetrySettings;
  width:number;
  height:number;
  map:(x:number,y:number,rect:Bounds)=>Point;
  disabled:boolean;
};
type Axis = 'x'|'y'|'both';
const modes = {vertical:'Vertical',horizontal:'Horizontal',cross:'Cruzada',radial:'Radial'} as const;

export function SymmetryGuide({settings,width,height,map,disabled}:Props) {
  const root=useRef<HTMLDivElement>(null);
  const control=useRef<HTMLDivElement>(null);
  const drag=useRef<{id:number; axis:Axis; start:Point; center:Point} | null>(null);
  const [size,setSize]=useState({width:0,height:0});
  const [preview,setPreview]=useState<Point|null>(null);
  const [adjust,setAdjust]=useState(false);
  const [open,setOpen]=useState(false);
  const update=useHarmonyStore(s=>s.setSymmetrySettings);
  useLayoutEffect(()=>{
    const el=root.current!;
    const resize=()=>setSize({width:el.clientWidth,height:el.clientHeight});
    const observer=new ResizeObserver(resize);
    resize();
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  function cancel() {
    setAdjust(false);
    drag.current=null;
    setPreview(null);
  }
  useEffect(()=>{
    if(disabled){ cancel(); setOpen(false); }
  },[disabled]);
  useEffect(()=>{
    if(!open && !preview && !adjust)return;
    const close=(e:globalThis.PointerEvent)=>{
      if(adjust && !(e.target as Element)?.closest?.('.symmetry-hit'))setAdjust(false);
      if(!control.current?.contains(e.target as Node))setOpen(false);
    };
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.stopPropagation();e.preventDefault();setOpen(false);cancel();}
    };
    window.addEventListener('pointerdown',close,true);
    window.addEventListener('keydown',key,true);
    window.addEventListener('blur',cancel);
    return ()=>{
      window.removeEventListener('pointerdown',close,true);
      window.removeEventListener('keydown',key,true);
      window.removeEventListener('blur',cancel);
    };
  },[open,!!preview,adjust]);

  // Invert the stage's pointer map, including camera, flip, rotation and pan.
  const rect={...size,left:0,top:0};
  const o=map(0,0,rect), u=map(1,0,rect), v=map(0,1,rect);
  const matrix=new DOMMatrix([u.x-o.x,u.y-o.y,v.x-o.x,v.y-o.y,o.x,o.y]).inverse();
  const center=preview ?? symmetryCenter(settings,width,height);
  const pos=matrix.transformPoint(center);
  const left=Math.max(16,Math.min(size.width-16,pos.x+(pos.x>size.width-42?-22:22)));
  const top=Math.max(16,Math.min(size.height-16,pos.y+(pos.y<42?22:-22)));
  const offscreen=pos.x<0 || pos.y<0 || pos.x>size.width || pos.y>size.height;
  const radial=settings.mode==='radial';
  const reach=Math.hypot(size.width,size.height)+Math.hypot(pos.x,pos.y);
  function begin(e:PointerEvent<SVGElement>,axis:Axis) {
    if(!adjust || disabled || e.button!==0 || !e.isPrimary || drag.current)return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={id:e.pointerId,axis,center,start:map(e.clientX,e.clientY,root.current!.getBoundingClientRect())};
    setPreview(center);
    setOpen(false);
  }
  function move(e:PointerEvent<SVGSVGElement>) {
    const d=drag.current;
    if(!d || d.id!==e.pointerId)return;
    const p=map(e.clientX,e.clientY,root.current!.getBoundingClientRect());
    const next={
      x:d.center.x+(d.axis==='y'?0:p.x-d.start.x),
      y:d.center.y+(d.axis==='x'?0:p.y-d.start.y)
    };
    if(e.type==='pointerup'){
      if(next.x!==d.center.x || next.y!==d.center.y){
        update(d.axis==='x' ? {x:next.x} : d.axis==='y' ? {y:next.y} : next);
      }
      cancel();
    }else setPreview(next);
  }
  function ray(angle:number,axis:Axis) {
    const dx=matrix.a*Math.cos(angle)+matrix.c*Math.sin(angle);
    const dy=matrix.b*Math.cos(angle)+matrix.d*Math.sin(angle);
    const k=reach/Math.hypot(dx,dy);
    const line={x1:radial?0:-dx*k,y1:radial?0:-dy*k,x2:dx*k,y2:dy*k};
    return <g key={angle}>
      <line {...line} stroke="currentColor" strokeWidth="1.5" strokeDasharray="7 5"/>
      <line {...line} className="symmetry-hit" stroke="transparent" strokeWidth="8"
        onPointerDown={e=>begin(e,axis)} />
    </g>;
  }
  return <div ref={root} className="symmetry-guide" data-adjust={adjust} data-disabled={disabled} data-dragging={!!preview}>
    <svg width="100%" height="100%" onPointerMove={move} onPointerUp={move}
      onPointerCancel={cancel} onLostPointerCapture={cancel} aria-hidden="true">
      <g transform={`translate(${pos.x} ${pos.y})`}>
        {radial ? Array.from({length:settings.sectors},(_,i)=>ray(2*Math.PI*i/settings.sectors-Math.PI/2,'both')) : <>
          {settings.mode!=='horizontal' && ray(Math.PI/2,'x')}
          {settings.mode!=='vertical' && ray(0,'y')}
        </>}
        <circle className="symmetry-hit" r="6" fill="var(--bg-panel)" stroke="currentColor" strokeWidth="2"
          onPointerDown={e=>begin(e,settings.mode==='vertical'?'x':settings.mode==='horizontal'?'y':'both')}/>
      </g>
    </svg>
    <div ref={control} className="symmetry-control" style={{left,top}} data-open={open} data-offscreen={offscreen}>
      <button className="symmetry-gear" aria-label="Configurar simetria" title="Configurar simetria"
        aria-expanded={open} onClick={()=>setOpen(!open)}><Settings size={16}/></button>
      {open && <div className="symmetry-options" role="group" aria-label="Simetria"
        style={{left:Math.max(6,Math.min(size.width-198,left-12))-left,
          top:Math.max(6,Math.min(size.height-198,top+18))-top}}>
        <div className="symmetry-modes">
          {(Object.keys(modes) as SymmetrySettings['mode'][]).map(mode=>
            <button key={mode} aria-pressed={settings.mode===mode} onClick={()=>update({mode})}>{modes[mode]}</button>)}
        </div>
        {radial && <label>Setores <input type="range" min={2} max={16} value={settings.sectors}
          onChange={e=>update({sectors:Number(e.target.value)})}/><output>{settings.sectors}</output></label>}
        <button className="symmetry-move" onClick={()=>{setOpen(false);setAdjust(true)}}>Mover régua</button>
        <button onClick={()=>update({x:null,y:null})}><Crosshair size={14}/>Centralizar</button>
      </div>}
    </div>
  </div>;
}
