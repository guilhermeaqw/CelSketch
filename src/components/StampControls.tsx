import { useRef,useState } from 'react';
import { storeStamp,useStampMedia } from '../utils/stampLibrary';
import type { BrushNode } from '../store/pressureCurves';

export function StampControls({node,update}:{node:BrushNode;update:(patch:Partial<BrushNode>)=>void}){
  const input=useRef<HTMLInputElement>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const media=useStampMedia(node.media);
  return <>
    <input hidden type="file" multiple ref={input} accept="image/*,video/mp4" onChange={async e=>{
      const files=Array.from(e.target.files??[]);
      e.target.value='';
      if(!files.length)return;
      setBusy(true);setError('');
      try{
        const {importStamp}=await import('../utils/importStamp');
        const data=await importStamp(files);
        const id=await storeStamp(data);
        if(input.current)update({media:id});
      }catch(err){setError(err instanceof Error?err.message:'Falha ao importar')}
      finally{setBusy(false)}
    }}/>
    <button disabled={busy} className="node-link" onClick={()=>input.current?.click()}>
      {media&&<img width={22} height={22} style={{objectFit:'contain'}} src={media.frames[0]}/>}
      {busy?'Importando…':media?media.frames.length+' quadros · Trocar':'GIF, MP4 ou imagens…'}
    </button>
    {error&&<small role="alert">{error}</small>}
    <label className="route">Velocidade<input type="range" style={{width:85}} min=".1" max="4" step=".1" value={node.speed??1} onChange={e=>update({speed:e.target.valueAsNumber})}/>{node.speed??1}×</label>
    <label className="route">Intervalo<input type="range" style={{width:85}} min="10" max="200" value={node.spacing??85} onChange={e=>update({spacing:e.target.valueAsNumber})}/>{node.spacing??85}%</label>
  </>;
}
