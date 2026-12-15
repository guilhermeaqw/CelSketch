import { useOutputCurve } from '../store/pressureCurves';
import { response } from '../utils/responseCurve';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Circle, Droplet, Spline } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { renderStroke } from '../utils/canvasRenderer';
import './QuickBrush.css';

import { appendSamples } from './canvas/pointerInput';
import type { Point } from '../types/harmony';

const names={size:'Tamanho',opacity:'Opacidade',smoothing:'Estabilizador'};
type Setting=keyof typeof names;
type Preview={kind:Setting;before:number;value:number;anchor:DOMRect};
function drawStabilizer(ctx:CanvasRenderingContext2D,value:number){
  const raw=Array.from({length:101},(_,i)=>({
    x:10+2*i,y:42+19*Math.sin(i*.07)+7*Math.sin(i*.91)+3*Math.cos(i*1.8),pressure:1
  }));
  const filtered:Point[]=[];
  appendSamples(filtered,raw,value,null);
  ctx.save();
  ctx.scale(2,2);
  ctx.lineJoin=ctx.lineCap='round';
  for(const points of [raw,filtered]){
    ctx.beginPath();
    ctx.strokeStyle=points===raw?'#888b9e':'#4b44ce';
    ctx.lineWidth=points===raw?1.4:3;
    for(const p of points)ctx.lineTo(p.x,p.y);
    ctx.stroke();
  }
  ctx.restore();
}

function Sample({size,opacity,anchor,kind,before,value}:Preview & {size:number;opacity:number}) {
  const smoothing=kind==='smoothing';
  const unit=kind==='size'?' px':'%';
  const eraseMode=useHarmonyStore(s=>s.activeTool==='eraser');
  const preset=useHarmonyStore(s=>eraseMode?s.eraserPreset:s.activeBrushPreset);
  const {curve}=useOutputCurve(preset,eraseMode);
  const alpha=useOutputCurve(preset,eraseMode,true);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const paint=()=>{
      const ctx=canvas.current?.getContext('2d');
      if(!ctx)return;
      const s=useHarmonyStore.getState();
      const erase=s.activeTool==='eraser';
      const scale=Math.min(1,60/size);
      ctx.clearRect(0,0,440,168);
      if(smoothing){drawStabilizer(ctx,value);return;}
      ctx.save();
      ctx.scale(2*scale,2*scale);
      if(erase){
        ctx.fillStyle='#414559';
        ctx.fillRect(0,0,220/scale,84/scale);
      }
      const margin=Math.max(14,size*scale/2+6);
      const points=Array.from({length:45},(_,i)=>{
        const t=i/44;
        return {x:(margin+(220-2*margin)*t)/scale,y:(42+Math.sin(t*2*Math.PI)*10)/scale,
          elapsedMs:t*1000,pressure:s.usePressure?alpha.enabled?Math.max(.08,Math.sin(Math.PI*t)):response(Math.max(.08,Math.sin(Math.PI*t)),curve):1};
      });
      renderStroke(ctx,{id:'quick-sample',pressureMapping:(s.usePressure||alpha.programs)&&alpha.enabled?{...alpha.programs,size:curve,opacity:alpha.curve}:undefined,tool:erase?'eraser':s.activeTool==='pencil'?'pencil':'brush',
        preset:erase?s.eraserPreset:s.activeBrushPreset,artLayer:'LA',swatchId:'preview',
        color:s.activeColor,size,opacity:opacity/100,smoothing:s.brushSmoothing,
        minSizeRatio:s.usePressure||alpha.programs?.sizeCode?(erase?s.eraserMinSize:s.brushMinSize)/100:1,points});
      ctx.restore();
    };
    let frame=requestAnimationFrame(paint);
    const refresh=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(paint);
    };
    if(alpha.programs?.stamp && !smoothing)window.addEventListener('celsketch:image-loaded',refresh);
    return ()=>{
      cancelAnimationFrame(frame);
      window.removeEventListener('celsketch:image-loaded',refresh);
    };
  },[size,opacity,curve,alpha.curve,alpha.programs,alpha.enabled,smoothing,value]);
  return createPortal(<div className="quick-sample" aria-hidden style={{
    left:Math.max(6,Math.min(innerWidth-240,anchor.left+anchor.width/2-117)),
    top:anchor.bottom+162<innerHeight?anchor.bottom+9:Math.max(4,anchor.top-160)}}>
    <header><strong>{names[kind]}</strong><span>{before}{unit} → <b>{value}{unit}</b></span></header>
    <canvas data-stabilizer={smoothing} width={440} height={168} ref={canvas}/>
    {smoothing?(value?'Cinza · original　Azul · suavizado':'Desativado · segue o movimento original'):
      (kind==='size'?(eraseMode?'Espessura da borracha':'Espessura do pincel'):eraseMode?'Intensidade da borracha':'Transparência da tinta')+(size>60?' · prévia reduzida':'')}
  </div>,document.body);
}

function Scrub({amount,kind,erase,commit,preview}:{amount:number;kind:Setting;erase:boolean;
  commit:(n:number)=>void;preview:(n:number|null,anchor?:DOMRect)=>void}) {
  const percent=kind!=='size';
  const min=kind==='smoothing'?0:percent?5:1, max=percent?100:erase?300:200;
  const label=kind==='smoothing'?'Estabilizador do traço · suaviza tremores':names[kind]+(erase?' da borracha':' do pincel');
  const [draft,setDraft]=useState<string|null>(null);
  const drag=useRef<{x:number;start:number;id:number;rect:DOMRect;value?:number}>();
  const clamp=(v:number)=>Math.max(min,Math.min(max,Math.round(v)));
  function cancel(){
    drag.current=undefined;
    setDraft(null);
    preview(null);
  }
  const skipBlur=useRef(false);
  useEffect(()=>{
    const stop=()=>{if(drag.current)cancel()};
    window.addEventListener('blur',stop);
    return ()=>window.removeEventListener('blur',stop);
  },[]);
  const shown=draft===null||draft===''?amount:clamp(Number(draft));
  return <label className="quick-scrub" title={label+' · Arraste ou clique para digitar'}>
    <em>{names[kind]}</em>
    {kind==='smoothing'?<Spline size={13}/>:percent?<Droplet size={13}/>:<Circle size={12}/>}
    <input inputMode="numeric" aria-label={label} value={draft??amount}
      onFocus={e=>preview(amount,e.currentTarget.getBoundingClientRect())}
      onPointerDown={e=>{
        if(e.button!==0 || !e.isPrimary || document.activeElement===e.currentTarget)return;
        e.preventDefault();
        if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
        e.currentTarget.setPointerCapture(e.pointerId);
        preview(amount,e.currentTarget.getBoundingClientRect());
        drag.current={id:e.pointerId,x:e.clientX,start:amount,rect:e.currentTarget.getBoundingClientRect()};
      }}
      onPointerMove={e=>{
        const d=drag.current;
        if(!d||d.id!==e.pointerId)return;
        const dx=e.clientX-d.x;
        if(d.value===undefined && Math.abs(dx)<3)return;
        d.value=clamp(d.start+dx*(percent ? 0.5 : 1));
        setDraft(String(d.value));
        preview(d.value,d.rect);
      }}
      onPointerUp={e=>{
        const d=drag.current;
        if(!d||d.id!==e.pointerId)return;
        cancel();
        if(d.value===undefined){e.currentTarget.focus();e.currentTarget.select();}
        else commit(d.value);
      }}
      onLostPointerCapture={()=>{if(drag.current)cancel()}}
      onPointerCancel={cancel}
      onChange={e=>{
        const value=e.currentTarget.value;
        if(!/^\d{0,3}$/.test(value))return;
        setDraft(value);
        preview(value?clamp(Number(value)):amount,e.currentTarget.getBoundingClientRect());
      }}
      onKeyDown={e=>{
        e.stopPropagation();
        if(e.key==='Escape'||e.key==='Enter'){
          e.preventDefault();
          if(e.key==='Enter' && e.currentTarget.value)commit(shown);
          cancel();
          skipBlur.current=true;
          e.currentTarget.blur();
          skipBlur.current=false;
        }
        if(e.key==='ArrowUp'||e.key==='ArrowDown'){
          e.preventDefault();
          const value=clamp(shown+(e.key==='ArrowUp'?1:-1));
          setDraft(String(value));preview(value,e.currentTarget.getBoundingClientRect());
        }
      }}
      onBlur={e=>{
        if(!skipBlur.current && draft!==null && e.currentTarget.value)commit(clamp(Number(e.currentTarget.value)));
        cancel();
      }}/>
    <span>{percent?'%':'px'}</span>
    <i style={{width:shown/max*100+'%'}}/>
  </label>;
}

export function QuickBrush(){
  const tool=useHarmonyStore(s=>s.activeTool);
  const erase=tool==='eraser';
  const size=useHarmonyStore(s=>erase?s.eraserSize:s.brushSize);
  const opacity=Math.round(useHarmonyStore(s=>erase?s.eraserOpacity:s.brushOpacity)*100);
  const hud=useHarmonyStore(s=>s.showBrushSizeHud);
  const smoothing=useHarmonyStore(s=>s.brushSmoothing);
  const [sample,setSample]=useState<Preview>();
  const preview=(kind:Setting,before:number)=>(value:number|null,anchor?:DOMRect)=>
    setSample(value!==null&&anchor?{kind,before,value,anchor}:undefined);
  const s=useHarmonyStore.getState();
  return <div className="quick-brush">
    <Scrub erase={erase} amount={size} kind="size" commit={erase?s.setEraserSize:s.setBrushSize} preview={preview('size',size)}/>
    <Scrub erase={erase} amount={opacity} kind="opacity" commit={v=>(erase?s.setEraserOpacity:s.setBrushOpacity)(v/100)} preview={preview('opacity',opacity)}/>
    <Scrub erase={erase} amount={smoothing} kind="smoothing" commit={s.setBrushSmoothing} preview={preview('smoothing',smoothing)}/>
    {hud&&sample&&<Sample {...sample} size={sample.kind==='size'?sample.value:size} opacity={sample.kind==='opacity'?sample.value:opacity}/>}
  </div>;
}
