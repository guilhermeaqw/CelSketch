import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, History, X } from 'lucide-react';
import { useHarmonyStore as store, type HarmonyState } from '../store/useHarmonyStore';
import { makeSnapshot } from '../store/storeHelpers';
import { resumeHistory } from '../store/slices/projectSlice';
import { paperColor } from '../utils/canvasPaper';
import { frameSlices } from '../utils/frameRenderer';
import { exportImages, getInterpolatedLayerTransform } from '../utils/layerResolver';
import { viewportLayer } from './canvas/infiniteView';
import { bounds } from './canvas/navigatorDocumentBounds';
import './HistoryViewer.css';

export async function renderPreview(s:HarmonyState, output:HTMLCanvasElement, signal:AbortSignal,limit=1440,transparent=false) {
  const images=exportImages();
  const work=document.createElement('canvas');
  try {
    const {layers,currentFrame:frame,canvasWidth:w,canvasHeight:h}=s;
    const areaJob=bounds(s);
    let area=areaJob.next();
    while(!area.done){
      await new Promise(r=>setTimeout(r,0));
      if(signal.aborted)return;
      area=areaJob.next();
    }
    const box=area.value;
    const scale=Math.min(1,limit/box.w,limit*.625/box.h);
    const width=Math.max(1,Math.round(box.w*scale)),height=Math.max(1,Math.round(box.h*scale));
    const view=new DOMMatrix().scale(scale).translate(-box.x,-box.y);
    await images.preload(layers,frame,frame,true,true);
    if(signal.aborted)return;
    const job=frameSlices(work,layers,frame,width,height,transparent?null:paperColor(s),false,s.postProcess,undefined,{
      scale,painter:l=>viewportLayer(view,w,h,getInterpolatedLayerTransform(l,frame)).paintCommitted
    });
    for(const _ of job){
      await new Promise(r=>setTimeout(r,0));
      if(signal.aborted)return;
    }
    output.width=width;
    output.height=height;
    const ctx=output.getContext('2d')!;
    ctx.drawImage(work,0,0);
    if(s.activeSelectionPolys?.length){
      ctx.setTransform(view);
      ctx.lineWidth=1.5/scale;
      ctx.beginPath();
      for(const poly of s.activeSelectionPolys){
        if(!poly.length)continue;
        ctx.moveTo(poly[0].x,poly[0].y);
        for(const p of poly)ctx.lineTo(p.x,p.y);
        ctx.closePath();
      }
      ctx.strokeStyle='#111';ctx.stroke();
      ctx.setLineDash([5/scale,5/scale]);ctx.strokeStyle='#fff';ctx.stroke();
    }
  }finally{images.release();work.width=0}
}

export default function HistoryViewer({close}:{close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const [source]=useState(()=>store.getState());
  const [states]=useState(()=>[...source.undoStack,makeSnapshot(source),...source.redoStack.slice().reverse()]);
  const current=source.undoStack.length, last=states.length-1;
  const [index,seek]=useState(current);
  const [ready,setReady]=useState(-1);
  const [error,setError]=useState('');
  const [confirm,ask]=useState(false);
  const selected=states[index];
  const frame=Math.min(source.currentFrame,selected.totalFrames??source.totalFrames);
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useLayoutEffect(()=>{
    const controller=new AbortController();
    setReady(-1);setError('');
    const timer=setTimeout(()=>{
      const scene={...source,...selected,currentFrame:frame,
        activeSelectionPolys:selected.selection?.polys??null};
      renderPreview(scene,canvas.current!,controller.signal).then(()=>{
        if(!controller.signal.aborted)setReady(index);
      }).catch(()=>{if(!controller.signal.aborted)setError('Não foi possível carregar esta etapa.')});
    },35);
    return ()=>{clearTimeout(timer);controller.abort()};
  },[source,index,selected,frame]);
  const canResume=ready===index && current!==index && !error;
  function resume(){
    if(!canResume)return;
    const s=store.getState();
    const patch=resumeHistory(s,source,index);
    if(patch===s){ask(false);setError('O projeto mudou. Reabra o histórico para atualizar a prévia.');return}
    store.setState(patch);
    close();
  }
  const missing=last-index;
  return <dialog className="cs-history" ref={dialog} aria-labelledby="history-title"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(confirm)ask(false);else close()}}>
    <header><History size={18}/><strong id="history-title">Histórico visual</strong>
      <span>Quadro {frame}</span><button aria-label="Fechar" onClick={close}><X size={17}/></button>
    </header>
    <div className="history-stage">
      <canvas ref={canvas} aria-label="Prévia da etapa" onPointerDown={e=>{
        if(e.button===0 && canResume)ask(true);
      }} style={{cursor:canResume?'pointer':'default'}}/>
      {(error||ready!==index)&&<span role="status">{error||'Carregando prévia…'}</span>}
    </div>
    {confirm?<footer role="alert">
      <div><strong>Continuar desta etapa?</strong>
      <p>{missing ? (missing===1?'A etapa seguinte será descartada.':'As '+missing+' etapas seguintes serão descartadas.'):'O projeto voltará à última etapa disponível.'} O gesto na prévia não será aplicado.</p></div>
      <button autoFocus onClick={()=>ask(false)}>Cancelar</button>
      <button className="history-primary" onClick={resume}>Continuar daqui</button>
    </footer>:<>
      <div className="history-track">
        <button aria-label="Etapa anterior" disabled={!index} onClick={()=>seek(index-1)}><ChevronLeft size={18}/></button>
        <input autoFocus type="range" aria-label="Etapa da obra" min={0} max={last} value={index}
          disabled={!last} onChange={e=>seek(e.target.valueAsNumber)}/>
        <button aria-label="Próxima etapa" disabled={index===last} onClick={()=>seek(index+1)}><ChevronRight size={18}/></button>
      </div>
      <footer><div>{last?'Etapa '+(index+1)+' de '+states.length:'Ainda não há edições nesta sessão'}
        {index===current && last>0?' · Atual':''}</div>
        <button onClick={()=>seek(current)} disabled={current===index}>Voltar à atual</button>
        <button className="history-primary" disabled={!canResume} onClick={()=>ask(true)}>Editar daqui</button>
      </footer>
    </>}
  </dialog>;
}
