import {timelapsePlan} from '../utils/timelapsePlan';
import {useEffect,useRef,useState} from 'react';
import {Pause,Play,X} from 'lucide-react';
import {decode,drawCapture,encodeTimelapse} from '../utils/encodeTimelapse';
import {openReel,type ReelSource} from '../store/recordings';
import {flushRecording} from './canvas/useTimelapseCapture';

export default function TimelapseStudio({name,close,progress,setProgress}:{
  name:string;close:()=>void;progress:number|null;setProgress:(n:number|null)=>void
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const [frames,setFrames]=useState<ReelSource>();
  const [playing,play]=useState(true);
  const [time,seek]=useState(0);
  const [seconds,setSeconds]=useState('1');
  const [mark,setMark]=useState('');
  const [position,move]=useState({x:1,y:1});
  const [error,report]=useState('');
  const duration=Number(seconds);
  const valid=duration>=.1&&duration<=3600;
  const busy=progress!==null;
  const length=frames?.length||0;
  const {index,opacity}=timelapsePlan(length||1,valid?duration:1).preview(time);
  const endpoints=useRef<HTMLImageElement[]>([]);
  const [loaded,setLoaded]=useState<HTMLImageElement>();
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    let live=true;
    flushRecording().then(openReel).then(async data=>{
      if(!live)return;
      if(!data.length)throw Error('Não há quadros disponíveis.');
      const last=data.length-1;
      const first=await decode(await data.get(0),0);
      const final=last ? await decode(await data.get(last),last) : first;
      if(!live)return;
      endpoints.current[0]=first;
      endpoints.current[last]=final;
      setLoaded(final);
      setSeconds(String(Math.min(3600,Math.max(1,Math.round(data.length/15*10)/10))));
      setFrames(data);
    }).catch(err=>{if(live)report(err.message)});
    return ()=>{live=false;el.close()};
  },[]);
  useEffect(()=>{
    if(!playing || !frames || !valid || busy)return;
    let last=performance.now(),id=0;
    const tick=(now:number)=>{
      const delta=(now-last)/1000;
      if(delta>=1/60){seek(t=>(t+delta/duration)%1);last=now}
      id=requestAnimationFrame(tick);
    };
    id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
  },[playing,frames,duration,valid,busy]);
  // Decode one frame at a time, skipping expired requests on slow disks.
  const requested=useRef(-1);
  const decoding=useRef(false);
  useEffect(()=>{
    if(!frames)return;
    requested.current=index;
    if(decoding.current)return;
    decoding.current=true;
    void (async()=>{
      try{
        let n;
        do {
          n=requested.current;
          const img=endpoints.current[n] ?? await decode(await frames.get(n),n);
          if(!canvas.current)return;
          setLoaded(img);
        }while(requested.current!==n);
      }catch(err){play(false);report(String(err))}
      finally{decoding.current=false}
    })();
  },[index,frames]);
  useEffect(()=>{
    const el=canvas.current,img=endpoints.current[index] ?? loaded;
    const first=endpoints.current[0];
    if(!el || !img || !first)return;
    if(el.width!==first.naturalWidth)el.width=first.naturalWidth;
    if(el.height!==first.naturalHeight)el.height=first.naturalHeight;
    drawCapture(el.getContext('2d')!,img,{mark,seconds:duration,...position},endpoints.current[length-1],opacity);
  },[loaded,position,mark,duration,length,opacity,index]);
  function place(e:React.PointerEvent<HTMLCanvasElement>){
    const r=e.currentTarget.getBoundingClientRect();
    const clamp=(v:number)=>Math.max(0,Math.min(1,v));
    move({x:clamp((e.clientX-r.left)/r.width),y:clamp((e.clientY-r.top)/r.height)});
  }
  async function save(){
    if(!valid||!frames||busy||!window.harmonyAPI)return;
    play(false);setProgress(0);report('');
    try{
      const bytes=await encodeTimelapse(frames,{...position,mark,seconds:duration},setProgress);
      const result=await window.harmonyAPI.saveBinaryFile(name.replace(/[<>:"/\\|?*]/g,'_')+'_timelapse.mp4','Timelapse MP4',['mp4'],bytes);
      if(result?.error)report(result.error);
      else if(!result?.canceled)close();
    }catch(err){report('Falha ao exportar. A gravação foi mantida. '+String(err))}
    finally{setProgress(null)}
  }
  return <dialog className="rec-studio" ref={dialog} aria-label="Timelapse" onCancel={e=>{e.preventDefault();if(!busy)close()}} onKeyDown={e=>e.stopPropagation()}>
    <header>Timelapse · {length} quadros<button disabled={busy} aria-label="Fechar" onClick={close}><X size={16}/></button></header>
    <div className="rec-preview"><canvas ref={canvas} style={{cursor:mark?'move':'default'}}
      onPointerDown={e=>{if(mark){e.currentTarget.setPointerCapture(e.pointerId);place(e)}}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))place(e)}}/></div>
    <fieldset disabled={busy}>
      <div><button aria-label={playing?'Pausar':'Reproduzir'} onClick={()=>play(!playing)}>{playing?<Pause size={14}/>:<Play size={14}/>}</button>
      <input type="range" min="0" max="1" step="0.001" value={time} aria-label="Posição no vídeo" onChange={e=>{play(false);seek(Number(e.target.value))}}/>
      {valid?(time*duration).toFixed(1)+' / '+duration+' s':'—'}</div>
      <div><label>Duração (s)<input type="number" min=".1" step=".1" max="3600" value={seconds} onChange={e=>setSeconds(e.target.value)}/></label>
      <label>Marca d’água<input type="text" maxLength={80} placeholder="Texto opcional" value={mark} onChange={e=>setMark(e.target.value)}/></label></div>
      {mark&&<small>Arraste na imagem para posicionar a marca.</small>}
      {!valid&&<small>Escolha de 0,1 a 3600 segundos.</small>}
      {valid&&length>duration*60&&<small>O vídeo usará até 60 quadros por segundo, mantendo o início e o fim.</small>}
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    <footer><button disabled={!frames||busy||!valid} onClick={save}>{busy?'Exportando '+progress+'%':'Exportar MP4'}</button></footer>
  </dialog>;
}
