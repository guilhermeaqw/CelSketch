import { useRef, useState } from 'react';
import './OpacityValue.css';

type Props = {
  value: number;
  label: string;
  min?: number;
  mixed?: boolean;
  disabled?: boolean;
  commit: (opacity: number) => void;
};

export function OpacityValue({value,label,min=0,mixed,disabled,commit}: Props) {
  const [draft,setDraft]=useState<string|null>(null);
  const cancelled=useRef(false);
  const percent=Math.round(value*100);
  return <input className="opacity-value" type="text" inputMode="numeric" disabled={disabled}
    aria-label={label+' em porcentagem'} title="Clique para digitar a opacidade"
    value={draft??(mixed?'—':percent+'%')}
    onFocus={e=>{
      cancelled.current=false;
      setDraft(mixed?'':String(percent));
      e.currentTarget.select();
    }}
    onClick={e=>e.currentTarget.select()}
    onChange={e=>setDraft(e.currentTarget.value)}
    onKeyDown={e=>{
      if(e.key!=='Enter'&&e.key!=='Escape')return;
      e.stopPropagation();
      e.preventDefault();
      cancelled.current=e.key==='Escape';
      e.currentTarget.blur();
    }}
    onBlur={()=>{
      setDraft(null);
      const text=draft?.trim().replace(/%$/,'').trim();
      if(cancelled.current||!text||!/^\d+$/.test(text))return;
      const next=Math.max(min,Math.min(100,Number(text)));
      if(mixed||next!==percent)commit(next/100);
    }}/>;
}
