import { shapeFio } from '../utils/fioNib';
import { isDabPreset } from '../utils/dabEligibility';
import { useOutputCurve } from '../store/pressureCurves';
import { response } from '../utils/responseCurve';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Circle, Droplet, Spline } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { renderStroke } from '../utils/canvasRenderer';
import './QuickBrush.css';
import { MAX_TIP_SIZE, tipPosition } from '../utils/brushSize';

import { appendSamples } from './canvas/pointerInput';
import type { Point } from '../types/harmony';

const names={size:'Tamanho',opacity:'Opacidade',smoothing:'Estabilizador'};
type Setting=keyof typeof names;
type Preview={kind:Setting;before:number;value:number;anchor:DOMRect};
// Replay one short pen gesture in both rows. The two samples have identical
// coordinates, pressure and timing, with only the stabilization amount changed.
const offsets=[0,-1,1,3,0,-2,-3,1,2,0,-2,1,4,2,-1,-2,1,3,0,-3,1,2,0,-1,0];
const gesture=Array.from({length:97},(_,i)=>{
  const t=i/96, j=Math.floor(i/4), f=i/4-j;
  const jitter=offsets[j]*(1-f)+(offsets[j+1]??0)*f;
  // A tapered flick, dipping at the start and sweeping up at the tip.
  const u=1-t;
  const x=138*(.36*u*u*t+1.34*u*t*t+t*t*t);
  const y=-5*u*u*u+54*u*u*t+15*u*t*t-13*t*t*t;
  return {x,y:y+.76*jitter,pressure:1};
});

function drawStabilizer(ctx:CanvasRenderingContext2D,value:number){
  ctx.save();
  ctx.scale(2,2);
  const style=getComputedStyle(ctx.canvas);
  const ink=style.getPropertyValue('--text-main');
  const muted=style.getPropertyValue('--text-muted');
  const accent=style.getPropertyValue('--signal');
  ctx.font='11px "Segoe UI", sans-serif';
  ctx.textBaseline='middle';
  ctx.lineCap='round';
  function row(y:number,label:string,amount:number,color:string){
    const points:Point[]=[];
    appendSamples(points,gesture,amount,null);
    ctx.fillStyle=muted;
    ctx.fillText(label,10,y);
    ctx.strokeStyle=color;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      ctx.beginPath();
      ctx.lineWidth=0.65+4.5*Math.sin(Math.PI*Math.pow(i/points.length,.67));
      ctx.moveTo(71+a.x,y+a.y);
      ctx.lineTo(71+b.x,y+b.y);
      ctx.stroke();
    }
  }
  row(21,'Original',0,ink);
  ctx.fillStyle=style.getPropertyValue('--studio-line');
  ctx.fillRect(10,42,200,0.5);
  row(63,'Resultado',value,value?accent:ink);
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
      if(preset==='fio_ink'&&!erase&&s.activeTool!=='pencil'&&s.usePressure&&!alpha.enabled)shapeFio(points,1,size);
      renderStroke(ctx,{id:'quick-sample',pressureMapping:(s.usePressure||alpha.programs)&&alpha.enabled?{...alpha.programs,size:curve,opacity:alpha.curve}:undefined,tool:erase?'eraser':s.activeTool==='pencil'?'pencil':'brush',
        dabErase:erase && isDabPreset(s.eraserPreset),preset:erase?s.eraserPreset:s.activeBrushPreset,artLayer:'LA',swatchId:'preview',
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
    {smoothing?(!value?'Desativado · traço direto':value<35?'Suavização leve · resposta rápida':value<70?'Menos tremores · leve atraso':'Traço mais suave · maior atraso'):
      (kind==='size'?(eraseMode?'Espessura da borracha':'Espessura do pincel'):eraseMode?'Intensidade da borracha':'Transparência da tinta')+(size>60?' · prévia reduzida':'')}
  </div>,document.body);
}

function Scrub({amount,kind,erase,commit,preview}:{amount:number;kind:Setting;erase:boolean;
  commit:(n:number)=>void;preview:(n:number|null,anchor?:DOMRect)=>void}) {
  const percent=kind!=='size';
  const min=kind==='smoothing'?0:percent?5:1, max=percent?100:MAX_TIP_SIZE;
  const label=kind==='smoothing'?'Estabilizador do traço · suaviza tremores':names[kind]+(erase?' da borracha':' do pincel');
  const [draft,setDraft]=useState<string|null>(null);
  const drag=useRef<{x:number;y:number;axis?:'x'|'y';start:number;id:number;rect:DOMRect;value?:number}>();
  const clamp=(v:number)=>Math.max(min,Math.min(max,Math.round(v)));
  function updateDrag(e:React.PointerEvent<HTMLInputElement>){
    const d=drag.current;
    if(!d||d.id!==e.pointerId)return;
    const dx=e.clientX-d.x, dy=d.y-e.clientY;
    const pen=e.pointerType==='pen';
    if(!d.axis){
      const x=Math.abs(dx), y=pen?Math.abs(dy):0;
      // Give a wobbly pen landing time to resolve into a deliberate direction.
      if(Math.max(x,y)<(pen?5:3) || (pen && Math.abs(x-y)<2 && Math.max(x,y)<9))return;
      d.axis=y>x?'y':'x';
    }
    const step=percent ? 0.5 : 1;
    const distance=(d.axis==='y'?dy:dx)*step;
    const extra=percent?0:Math.max(0,Math.abs(distance)-100);
    const raw=d.start+distance+Math.sign(distance)*(extra/400)**3*(max-300);
    const value=clamp(raw);
    // Discard overshoot so reversing the pen responds immediately at either end.
    if(pen && (raw<min || raw>max)){
      d.start=value;
      d.x=e.clientX;
      d.y=e.clientY;
    }
    if(value===d.value)return;
    d.value=value;
    setDraft(String(value));
    preview(value,d.rect);
  }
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
        if(e.button!==0 || !e.isPrimary || drag.current || (e.pointerType!=='pen' && document.activeElement===e.currentTarget))return;
        e.preventDefault();
        const start=shown;
        if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
        e.currentTarget.setPointerCapture(e.pointerId);
        const rect=e.currentTarget.getBoundingClientRect();
        preview(start,rect);
        drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,start,rect};
      }}
      onPointerMove={updateDrag}
      onPointerUp={e=>{
        const d=drag.current;
        if(!d||d.id!==e.pointerId)return;
        if(e.pointerType==='pen')updateDrag(e);
        cancel();
        if(d.value===undefined){e.currentTarget.focus();e.currentTarget.select();}
        else commit(d.value);
      }}
      onLostPointerCapture={e=>{if(drag.current?.id===e.pointerId)cancel()}}
      onPointerCancel={e=>{if(drag.current?.id===e.pointerId)cancel()}}
      onChange={e=>{
        const value=e.currentTarget.value;
        if(!(percent ? /^\d{0,4}$/ : /^\d{0,5}$/).test(value))return;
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
    <i style={{width:(percent?shown/max:tipPosition(shown))*100+'%'}}/>
  </label>;
}

export function QuickBrush(){
  const tool=useHarmonyStore(s=>s.activeTool);
  const erase=tool==='eraser';
  const size=useHarmonyStore(s=>erase?s.eraserSize:s.brushSize);
  const bucket=tool==='paint'||tool==='enclosefill';
  const opacity=Math.round(useHarmonyStore(s=>erase?s.eraserOpacity:bucket?s.bucketOpacity:s.brushOpacity)*100);
  const hud=useHarmonyStore(s=>s.showBrushSizeHud);
  const smoothing=useHarmonyStore(s=>s.brushSmoothing);
  const [sample,setSample]=useState<Preview>();
  const preview=(kind:Setting,before:number)=>(value:number|null,anchor?:DOMRect)=>
    setSample(value!==null&&anchor?{kind,before,value,anchor}:undefined);
  const s=useHarmonyStore.getState();
  return <div className="quick-brush">
    <Scrub erase={erase} amount={size} kind="size" commit={erase?s.setEraserSize:s.setBrushSize} preview={preview('size',size)}/>
    <Scrub erase={erase} amount={opacity} kind="opacity" commit={v=>(erase?s.setEraserOpacity:bucket?s.setBucketOpacity:s.setBrushOpacity)(v/100)} preview={preview('opacity',opacity)}/>
    <Scrub erase={erase} amount={smoothing} kind="smoothing" commit={s.setBrushSmoothing} preview={preview('smoothing',smoothing)}/>
    {hud&&sample&&<Sample {...sample} size={sample.kind==='size'?sample.value:size} opacity={sample.kind==='opacity'?sample.value:opacity}/>}
  </div>;
}
