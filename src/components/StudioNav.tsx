import { SidebarHighlight } from './SidebarHighlight';
import { useState, type CSSProperties } from 'react';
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
  const [hover,setHover] = useState<number | null>(null);
  const [focus,setFocus] = useState<number | null>(null);
  const preview = hover ?? focus ?? index;
  return <nav onPointerLeave={()=>setHover(null)} onBlur={e=>{
    if (!e.currentTarget.contains(e.relatedTarget)) setFocus(null);
  }} className="studio-nav" aria-label={label}
    style={{'--nav-preview':Math.max(0,preview),'--nav-count':choices.length,'--nav-index':Math.max(0,index)} as CSSProperties}>
    {launcher ? <SidebarHighlight/> : <i aria-hidden="true" className="studio-nav-preview"/>}
    <i aria-hidden="true" className="studio-nav-marker"/>
    {choices.map(({id,label:caption,icon:Icon},i)=>
      <button type="button" key={id} className="panel-tab" aria-pressed={value===id}
        onPointerEnter={e=>{if(!launcher && e.pointerType!=='touch')setHover(i);}} onFocus={()=>{if(!launcher)setFocus(i)}}
        onKeyDown={e=>{
          const offsets: Record<string,number> = launcher
            ? {ArrowDown:1,ArrowUp:-1,ArrowRight:1,ArrowLeft:-1}
            : {ArrowRight:1,ArrowLeft:-1};
          if (!(e.key in offsets)) return;
          e.preventDefault(); e.stopPropagation();
          const next=(i+offsets[e.key]+choices.length)%choices.length;
          const buttons=e.currentTarget.parentElement?.querySelectorAll('button');
          buttons?.[next]?.focus(); onChange(choices[next].id);
        }}
        data-launcher-tab={launcher?id:undefined} onClick={()=>onChange(id)}>
        <Icon size={14} aria-hidden="true"/><span>{caption}</span>
      </button>)}
  </nav>;
}

