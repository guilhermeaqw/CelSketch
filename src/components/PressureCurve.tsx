import './PressureCurve.css';
import { lazy, Suspense, useState } from 'react';
import { Workflow } from 'lucide-react';
import { CurveEditor } from './CurveEditor';
import type { BrushPresetId } from '../types/harmony';
const BrushNodes=lazy(()=>import('./BrushNodes'));

export function PressureCurve({preset,erase=false}:{preset:BrushPresetId;erase?:boolean}){
  const [alpha,setAlpha]=useState(false);

  return <>
    <div className="curve-tabs">
      <button aria-pressed={!alpha} onClick={()=>setAlpha(false)}>Tamanho</button>
      <button aria-pressed={alpha} onClick={()=>setAlpha(true)}>Opacidade</button>
    </div>
    <CurveEditor key={String(alpha)} {...{preset,erase,alpha}}/>
  </>;
}

export function CurveOpenButton({preset,erase=false}:{preset:BrushPresetId;erase?:boolean}){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="curve-open" aria-haspopup="dialog" onClick={()=>setOpen(true)}><Workflow size={14}/>Editar em nós</button>
    {open&&<Suspense fallback={null}><BrushNodes preset={preset} erase={erase} close={()=>setOpen(false)}/></Suspense>}
  </>;
}
