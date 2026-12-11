import type { CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';

interface Choice<T extends string> { id: T; label: string; icon: LucideIcon }
interface Props<T extends string> {
  label: string;
  choices: readonly Choice<T>[];
  value: T;
  onChange: (id:T)=>void;
  launcher?: boolean;
}
export function StudioNav<T extends string>({ label,choices,value,onChange,launcher }:Props<T>) {
  const index = choices.findIndex(choice=>choice.id===value);
  return <nav className="studio-nav" aria-label={label}
    style={{'--nav-count':choices.length,'--nav-index':Math.max(0,index)} as CSSProperties}>
    <i aria-hidden="true" className="studio-nav-marker"/>
    {choices.map(({id,label:caption,icon:Icon})=>
      <button type="button" key={id} className="panel-tab" aria-pressed={value===id}
        data-launcher-tab={launcher?id:undefined} onClick={()=>onChange(id)}>
        <Icon size={14} aria-hidden="true"/><span>{caption}</span>
      </button>)}
  </nav>;
}

