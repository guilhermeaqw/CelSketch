import { Check, Eye, EyeOff, Lock, RotateCcw, X, Layers } from 'lucide-react';
import type { ReactNode } from 'react';
import { useFilterPanelDrag } from './useFilterPanelDrag';
import { useFilterShortcuts } from './useFilterShortcuts';
import './AdjustmentPanel.css';

type PanelProps = {
  title:string; icon:ReactNode; target:string; scope:string; blocked:boolean;
  preview:boolean; onPreview:(enabled:boolean)=>void;
  allFrames:boolean; onFrames:(enabled:boolean)=>void;
  noop:boolean; busy?:boolean; error?:string;
  close:()=>void; reset:()=>void; apply:()=>void; children:ReactNode;
};
function enter(e:KeyboardEvent) {
  return !e.isComposing && !e.repeat && !(e.target instanceof HTMLButtonElement);
}

export function AdjustmentPanel({title,icon,target,scope,blocked,preview,onPreview,
  allFrames,onFrames,noop,busy,error,close,reset,apply,children}:PanelProps) {
  const {pos,panelRef,handleHeaderPointerDown,handleHeaderPointerMove,handleHeaderPointerUp}=useFilterPanelDrag();
  useFilterShortcuts(true,close,apply,enter);
  return <div className="studio-dialog cs-adjust" ref={panelRef} role="dialog" aria-label={title}
    style={pos ? {left:pos.x,top:pos.y,right:'auto'} : undefined}>
    <div className="adj-title" onPointerDown={handleHeaderPointerDown} onPointerMove={handleHeaderPointerMove}
      onPointerUp={handleHeaderPointerUp} onPointerCancel={handleHeaderPointerUp} onLostPointerCapture={handleHeaderPointerUp}>
      {icon}<strong>{title}</strong>
      <button aria-pressed={preview} title={preview?'Ver original':'Mostrar prévia'} onClick={()=>onPreview(!preview)}>
        {preview?<Eye size={15}/>:<EyeOff size={15}/>}Prévia
      </button>
      <button aria-label="Fechar" title="Fechar (Esc)" onClick={close}><X size={16}/></button>
    </div>
    <div className="adj-target" data-blocked={blocked}>
      {blocked?<Lock size={13}/>:<Layers size={13}/>}<span title={target}>{target}</span>
      {!blocked && <span>{scope}</span>}
    </div>
    <fieldset disabled={busy}>
      {children}
      <label className="adj-frames"><input type="checkbox" checked={allFrames} onChange={e=>onFrames(e.target.checked)}/>Todos os quadros</label>
    </fieldset>
    {error && <div role="alert">{error}</div>}
    <div className="adj-actions">
      <button onClick={reset} title="Redefinir controles" disabled={busy}><RotateCcw size={14}/>Redefinir</button>
      <button onClick={close}>Cancelar</button>
      <button className="adj-apply" onClick={apply} disabled={busy||blocked||noop}>
        <Check size={14}/>{busy?'Aplicando…':'Aplicar'}
      </button>
    </div>
  </div>;
}

export function AdjustmentRange({label,min,max,value,change,reset,suffix='',factor=1}:{
  label:string; min:number; max:number; value:number; change:(value:number)=>void;
  reset:number; suffix?:string; factor?:number;
}) {
  const display=(factor===1?String(value):(value/factor).toFixed(2).replace('.',','))+suffix;
  return <label className="adj-range">
    <span>{label}<span className="adj-value">{display}</span></span>
    <input type="range" min={min} max={max} value={value} aria-label={label} aria-valuetext={display}
      onChange={e=>change(e.target.valueAsNumber/factor)}
      onDoubleClick={()=>change(reset)}/>
  </label>;
}
