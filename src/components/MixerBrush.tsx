import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import { Pipette,X } from 'lucide-react';
import {useHarmonyStore} from '../store/useHarmonyStore';
import {renderFrameToCanvas} from '../utils/canvasRenderer';
import {exportImages,getCachedImage} from '../utils/layerResolver';
import type {Stamp} from '../utils/stampLibrary';
import type {Point} from '../types/harmony';
import './MixerBrush.css';

type Area={id:number;x:number;y:number;r:number};
type Props={map:(x:number,y:number)=>Point; blocked:boolean;setStamp:(s?:Stamp)=>void};

async function capture(center:Point,r:number){
  const {layers,currentFrame,canvasWidth:w,canvasHeight:h}=useHarmonyStore.getState();
  const images=exportImages();
  const source=document.createElement('canvas');
  try{
    await images.preload(layers,currentFrame,currentFrame);
    renderFrameToCanvas(source,layers,currentFrame,w,h,null,false);
    const tile=document.createElement('canvas');
    const size=tile.width=tile.height=Math.min(512,Math.max(2,Math.round(r*2)));
    const ctx=tile.getContext('2d')!;
    ctx.drawImage(source,center.x-r,center.y-r,2*r,2*r,0,0,size,size);
    const edge=ctx.createRadialGradient(size/2,size/2,size*.39,size/2,size/2,size*.5);
    edge.addColorStop(0,'#000');edge.addColorStop(1,'transparent');
    ctx.globalCompositeOperation='destination-in';
    ctx.fillStyle=edge;ctx.fillRect(0,0,size,size);
    if(!ctx.getImageData(0,0,size,size).data.some((v,i)=>i%4===3&&v))throw Error('Escolha uma área pintada');
    return tile;
  }finally{images.release();source.width=0}
}

export function MixerBrush({map,blocked,setStamp}:Props){
  const [selecting,select]=useState(false);
  const [busy,loading]=useState(false);
  const [error,warn]=useState('');
  const [tile,setTile]=useState<HTMLCanvasElement>();
  const [mix,setMix]=useState(0);
  const [area,show]=useState<Area>();
  const start=useRef<Area>();
  const generation=useRef(0);
  const tool=useHarmonyStore(s=>s.activeTool);
  const preset=useHarmonyStore(s=>s.activeBrushPreset);
  const color=useHarmonyStore(s=>s.activeColor);
  function close(){
    generation.current++;loading(false);select(false);setTile(undefined);setStamp(undefined);warn('');
    start.current=undefined;show(undefined);
  }
  useEffect(()=>{if(tool!=='brush')close()},[tool]);
  useLayoutEffect(()=>{close()},[preset]);
  useEffect(()=>()=>{generation.current++},[]);
  useEffect(()=>{
    const begin=()=>{if(!blocked&&!busy){warn('');select(true)}};
    const cancel=(e:KeyboardEvent)=>{
      if(e.key==='Escape'&&(selecting||busy||tile)&&!document.querySelector('dialog[open]')){
        e.preventDefault();e.stopPropagation();close();
      }
    };
    function tip(e:Event){
      const id=++generation.current;
      const img=new Image();
      img.onload=()=>{
        if(id!==generation.current)return;
        const c=document.createElement('canvas');
        c.width=img.width;c.height=img.height;
        c.getContext('2d')!.drawImage(img,0,0);
        setTile(c);setMix(0);select(false);loading(false);
      };
      img.src=(e as CustomEvent).detail.url;
    }
    window.addEventListener('celsketch:use-tip',tip);
    window.addEventListener('celsketch:mixer-sample',begin);
    window.addEventListener('keydown',cancel,true);
    return ()=>{window.removeEventListener('celsketch:use-tip',tip);window.removeEventListener('celsketch:mixer-sample',begin);window.removeEventListener('keydown',cancel,true)};
  },[blocked,busy,selecting,tile]);
  useEffect(()=>{
    if(!tile)return;
    const c=document.createElement('canvas');
    c.width=c.height=tile.width;
    const ctx=c.getContext('2d')!;
    ctx.drawImage(tile,0,0);
    ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=mix/100;
    ctx.fillStyle=color;ctx.fillRect(0,0,c.width,c.height);
    const url=c.toDataURL();
    let live=true;
    getCachedImage(url).decode().then(()=>{
      if(live)setStamp({frames:[url],durations:[1000],speed:1,spacing:35});
    },()=>{if(live)warn('Falha ao carregar a amostra')});
    return ()=>{live=false};
  },[tile,mix,mix?color:'',setStamp]);
  if(!selecting&&!busy&&!tile)return null;
  const radius=(e:React.PointerEvent)=>Math.max(2,Math.hypot(e.clientX-start.current!.x,e.clientY-start.current!.y));
  return <>
    {(selecting||busy)&&<div className="mixer-picker" data-mixer-picker
      onPointerDown={e=>{
        if(busy||e.button!==0||start.current)return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current={id:e.pointerId,x:e.clientX,y:e.clientY,r:2};show(start.current);
      }}
      onPointerMove={e=>{if(start.current?.id===e.pointerId)show({...start.current,r:radius(e)})}}
      onPointerCancel={()=>{start.current=undefined;show(undefined)}}
      onPointerUp={async e=>{
        const a=start.current;
        if(!a||a.id!==e.pointerId)return;
        const center=map(a.x,a.y),edge=map(a.x+radius(e),a.y);
        const r=Math.hypot(edge.x-center.x,edge.y-center.y);
        start.current=undefined;show(undefined);
        const id=++generation.current;
        loading(true);
        try{
          const image=await capture(center,r);
          if(generation.current!==id)return;
          const s=useHarmonyStore.getState();
          s.setTool('brush');setTile(image);setMix(0);warn('');select(false);
        }catch(err){if(generation.current===id)warn(err instanceof Error?err.message:'Falha ao capturar')}
        finally{if(generation.current===id)loading(false)}
      }}>
      {area&&<span style={{left:area.x-area.r,top:area.y-area.r,width:area.r*2,height:area.r*2}}/>}
    </div>}
    <div className="mixer-strip">
      {busy?'Capturando…':selecting?(error||'Arraste do centro até a borda da amostra'):<>
        <button title="Capturar outra área" onClick={()=>select(true)}><Pipette size={15}/></button>
        <label>Misturar com a cor ativa <input type="range" aria-label="Misturar com a cor ativa" value={mix} onChange={e=>setMix(e.target.valueAsNumber)}/> {mix}%</label>
      </>}
      <button aria-label="Sair do Mixer Brush" title="Sair do Mixer Brush (Esc)" onClick={close}><X size={15}/></button>
    </div>
  </>;
}
