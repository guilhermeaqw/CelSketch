import { useRef,useState } from 'react';
import { stampChannels,storeStamp,useStampMedia } from '../utils/stampLibrary';
import type { BrushNode } from '../store/pressureCurves';
import { X } from 'lucide-react';

type Slot=typeof stampChannels[number];
const labels={x:'Posição X',y:'Posição Y',rotation:'Rotação',aspect:'Proporção'};
export const slotY=(i:number)=>58+i*30;

export function StampControls({node,update,source,names,allowed,multiple}:{
  node:BrushNode;update:(patch:Partial<BrushNode>)=>void;
  source:number|null;names:string[];allowed:(id:number)=>boolean;multiple:boolean;
}){
  const latestUpdate=useRef(update);
  latestUpdate.current=update;
  function connect(slot:Slot|'weight',id?:number){
    if(id!==undefined&&!allowed(id))return;
    if(slot==='weight'){
      update({weightInput:id});
      return;
    }
    const modulation={...node.modulation};
    if(id===undefined)delete modulation[slot];
    else modulation[slot]=id;
    update({modulation:Object.keys(modulation).length?modulation:undefined});
  }
  const input=useRef<HTMLInputElement>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const media=useStampMedia(node.media);
  function signal(slot:Slot|'weight',i:number){
      const value=slot==='weight'?node.weightInput:node.modulation?.[slot];
      const linked=value!==undefined&&allowed(value);
      const label=slot==='weight'?'Mistura':labels[slot];
      return <div key={slot} className={slot==='weight'?'weight-slot':'stamp-slot'}>
        <button className="jack" data-channel={slot} style={{top:slotY(i)-10}}
          title={'Conectar '+label} disabled={source===null||!allowed(source)}
          onClick={()=>source!==null&&connect(slot,source)}/>
        {label}
        <select aria-label={'Entrada de '+label} value={linked?value:''}
          onChange={e=>connect(slot,e.target.value===''?undefined:Number(e.target.value))}>
          <option value="">Sem conexão</option>
          {names.map((name,id)=>allowed(id)&&<option key={id} value={id}>{name}</option>)}
        </select>
        <button className="stamp-unlink" title={'Desconectar '+label} disabled={!linked}
          onClick={()=>connect(slot)}><X size={13}/></button>
      </div>;
  }
  return <>
    {stampChannels.map(signal)}
    {(multiple||node.weightInput!==undefined||node.weight!==undefined)&&<>
      {signal('weight',stampChannels.length)}
      <label className="route stamp-weight">Peso
        <input type="range" min={0} max={100} step={1} aria-label="Peso do carimbo"
          value={node.weight??100} onChange={e=>update({weight:e.target.valueAsNumber})}/>
        <span>{node.weight??100}%</span>
      </label>
    </>}
    <input hidden type="file" multiple ref={input} accept="image/*,video/mp4" onChange={async e=>{
      const files=Array.from(e.target.files??[]);
      e.target.value='';
      if(!files.length)return;
      setBusy(true);setError('');
      try{
        const {importStamp}=await import('../utils/importStamp');
        const data=await importStamp(files);
        const id=await storeStamp(data);
        if(input.current)latestUpdate.current({media:id});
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
