import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X,GripHorizontal} from 'lucide-react';
import {useHarmonyStore as store} from '../store/useHarmonyStore';
import {renderPreview} from './HistoryViewer';
import './ArtworkTools.css';

// A single reduced projection per document, independent camera per panel.
const clients=new Map<HTMLCanvasElement,(error:boolean)=>void>();
let stop:(()=>void)|undefined;
function subscribe(canvas:HTMLCanvasElement,fail:(error:boolean)=>void){
  clients.set(canvas,fail);
  if(clients.size===1)stop=startProjection();
  else{
    const first=clients.keys().next().value!;
    canvas.width=first.width;canvas.height=first.height;
    canvas.getContext('2d')!.drawImage(first,0,0);
  }
  return ()=>{
    clients.delete(canvas);
    if(!clients.size){stop?.();stop=undefined}
  };
}
function startProjection(){
  const buffer=document.createElement('canvas');
  const controller=new AbortController();
  let timer:number|undefined,busy=false,pending=false;
  function schedule(){
    pending=true;
    if(timer===undefined&&!busy)timer=window.setTimeout(run,130);
  }
  async function run(){
    timer=undefined;
    if((window as Window & {__celsketchDrawing?:boolean}).__celsketchDrawing){schedule();return}
    pending=false;busy=true;
    const s=store.getState();
    try{
      await renderPreview({...s,activeSelectionPolys:null},buffer,controller.signal,1920);
      if(controller.signal.aborted||s.activeSceneId!==store.getState().activeSceneId)return;
      for(const [target,fail] of clients){
        if(target.width!==buffer.width)target.width=buffer.width;
        if(target.height!==buffer.height)target.height=buffer.height;
        const ctx=target.getContext('2d')!;
        ctx.globalCompositeOperation='copy';ctx.drawImage(buffer,0,0);
        fail(false);
      }
    }catch{
      if(!controller.signal.aborted)for(const fail of clients.values())fail(true);
    }finally{
      busy=false;
      if(pending&&!controller.signal.aborted)schedule();
    }
  }
  schedule();
  const unsubscribe=store.subscribe((s,p)=>{
    if(s.layers!==p.layers||s.currentFrame!==p.currentFrame||s.postProcess!==p.postProcess||
      s.canvasWidth!==p.canvasWidth||s.canvasHeight!==p.canvasHeight||s.infiniteCanvas!==p.infiniteCanvas||
      s.activeSceneId!==p.activeSceneId)schedule();
  });
  return ()=>{clearTimeout(timer);controller.abort();unsubscribe();buffer.width=0};
}

export default function ArtworkView({index,close}:{index:number;close:()=>void}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const panel=useRef<HTMLElement>(null);
  const [error,fail]=useState(false);
  const drag=useRef<{x:number;y:number;id:number;move:boolean}>();
  const [zoom,setZoom]=useState(1);
  const pan=useRef({x:0,y:0});
  function adjust(z:number,x=0,y=0){
    const n=Math.max(.5,Math.min(12,z));
    pan.current.x=x+(pan.current.x-x)*n/zoom;
    pan.current.y=y+(pan.current.y-y)*n/zoom;
    setZoom(n);paint();
  }
  function paint(){
    if(canvas.current)canvas.current.style.translate=pan.current.x+'px '+pan.current.y+'px';
  }
  useEffect(()=>subscribe(canvas.current!,fail),[]);
  return createPortal(<aside className="cs-art-view" ref={panel}
    style={{left:Math.max(0,Math.min(innerWidth-360,90+index*44)),top:Math.max(0,Math.min(innerHeight-240,110+index*48))}}
    onPointerDown={e=>{
      const el=e.target as HTMLElement;
      if(e.button!==0||el.closest('button')||el===panel.current)return;
      const move=!!el.closest('header'),r=panel.current!.getBoundingClientRect();
      drag.current={move,id:e.pointerId,x:e.clientX-(move?r.left:pan.current.x),y:e.clientY-(move?r.top:pan.current.y)};
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e=>{
      const d=drag.current;if(!d||d.id!==e.pointerId)return;
      const x=e.clientX-d.x,y=e.clientY-d.y;
      if(d.move){
        const el=e.currentTarget;
        el.style.left=Math.max(0,Math.min(innerWidth-el.offsetWidth,x))+'px';
        el.style.top=Math.max(0,Math.min(innerHeight-40,y))+'px';
      }else{pan.current={x,y};paint()}
    }} onLostPointerCapture={()=>{drag.current=undefined}}>
    <header><GripHorizontal size={15}/>Vista {index+1}
      <button title="Diminuir" onClick={()=>adjust(zoom/1.25)}>−</button>
      <button title="Enquadrar" onClick={()=>{pan.current={x:0,y:0};adjust(1)}}>{Math.round(zoom*100)}%</button>
      <button title="Ampliar" onClick={()=>adjust(zoom*1.25)}>+</button>
      <button title="Fechar vista" onClick={close}><X size={15}/></button>
    </header>
    <div onWheel={e=>{
      e.stopPropagation();
      const r=e.currentTarget.getBoundingClientRect();
      adjust(zoom*Math.exp(-e.deltaY*.002),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);
    }}>
      <canvas ref={canvas} style={{transform:'scale('+zoom+')'}}/>
      {error&&<span>Prévia indisponível</span>}
    </div>
  </aside>,document.body);
}
