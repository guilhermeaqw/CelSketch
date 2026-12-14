import { usePressureCurve } from '../store/pressureCurves';
import { response } from '../utils/responseCurve';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Circle, Droplet } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { renderStroke } from '../utils/canvasRenderer';
import './QuickBrush.css';

function Sample({size,opacity,anchor}:{size:number;opacity:number;anchor:DOMRect}) {
  const eraseMode=useHarmonyStore(s=>s.activeTool==='eraser');
  const preset=useHarmonyStore(s=>eraseMode?s.eraserPreset:s.activeBrushPreset);
  const {curve}=usePressureCurve(preset,eraseMode);
  const alpha=usePressureCurve(preset,eraseMode,true);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
      const ctx=canvas.current?.getContext('2d');
      if(!ctx)return;
      const s=useHarmonyStore.getState();
      const erase=s.activeTool==='eraser';
      const scale=Math.min(1,60/size);
      ctx.clearRect(0,0,440,168);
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
          pressure:s.usePressure?alpha.enabled?Math.max(.08,Math.sin(Math.PI*t)):response(Math.max(.08,Math.sin(Math.PI*t)),curve):1};
      });
      renderStroke(ctx,{id:'quick-sample',pressureMapping:s.usePressure&&alpha.enabled?{size:curve,opacity:alpha.curve}:undefined,tool:erase?'eraser':s.activeTool==='pencil'?'pencil':'brush',
        preset:erase?s.eraserPreset:s.activeBrushPreset,artLayer:'LA',swatchId:'preview',
        color:s.activeColor,size,opacity:opacity/100,smoothing:s.brushSmoothing,
        minSizeRatio:s.usePressure?(erase?s.eraserMinSize:s.brushMinSize)/100:1,points});
      ctx.restore();
    });
    return ()=>cancelAnimationFrame(frame);
  },[size,opacity,curve,alpha.curve,alpha.enabled]);
  return createPortal(<div className="quick-sample" aria-hidden style={{
    left:Math.max(6,Math.min(innerWidth-240,anchor.left+anchor.width/2-117)),
    top:anchor.bottom+130<innerHeight?anchor.bottom+9:Math.max(4,anchor.top-127)}}>
    <canvas width={440} height={168} ref={canvas}/>
    {size} px · {opacity}%{size>60?' · reduzido':''}
  </div>,document.body);
}

function Scrub({amount,alpha,erase,commit,preview}:{amount:number;alpha:boolean;erase:boolean;
  commit:(n:number)=>void;preview:(n:number|null,anchor?:DOMRect)=>void}) {
  const min=alpha?5:1, max=alpha?100:erase?300:200;
  const label=(alpha?'Opacidade':'Tamanho')+(erase?' da borracha':' do pincel');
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
    {alpha?<Droplet size={13}/>:<Circle size={12}/>}
    <input inputMode="numeric" aria-label={label} value={draft??amount}
      onPointerDown={e=>{
        if(e.button!==0 || !e.isPrimary || document.activeElement===e.currentTarget)return;
        e.preventDefault();
        if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current={id:e.pointerId,x:e.clientX,start:amount,rect:e.currentTarget.getBoundingClientRect()};
      }}
      onPointerMove={e=>{
        const d=drag.current;
        if(!d||d.id!==e.pointerId)return;
        const dx=e.clientX-d.x;
        if(d.value===undefined && Math.abs(dx)<3)return;
        d.value=clamp(d.start+dx*(alpha ? 0.5 : 1));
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
        if(value)preview(clamp(Number(value)),e.currentTarget.getBoundingClientRect());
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
    <span>{alpha?'%':'px'}</span>
    <i style={{width:shown/max*100+'%'}}/>
  </label>;
}

export function QuickBrush(){
  const tool=useHarmonyStore(s=>s.activeTool);
  const erase=tool==='eraser';
  const size=useHarmonyStore(s=>erase?s.eraserSize:s.brushSize);
  const opacity=Math.round(useHarmonyStore(s=>erase?s.eraserOpacity:s.brushOpacity)*100);
  const hud=useHarmonyStore(s=>s.showBrushSizeHud);
  const [sample,setSample]=useState<{size:number;opacity:number;anchor:DOMRect}>();
  const s=useHarmonyStore.getState();
  return <div className="quick-brush">
    <Scrub erase={erase} amount={size} alpha={false} commit={erase?s.setEraserSize:s.setBrushSize}
      preview={(v,anchor)=>setSample(v!==null&&anchor?{size:v,opacity,anchor}:undefined)}/>
    <Scrub erase={erase} amount={opacity} alpha commit={v=>(erase?s.setEraserOpacity:s.setBrushOpacity)(v/100)}
      preview={(v,anchor)=>setSample(v!==null&&anchor?{size,opacity:v,anchor}:undefined)}/>
    {hud&&sample&&<Sample {...sample}/>}
  </div>;
}
