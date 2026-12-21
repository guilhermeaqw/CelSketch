import { Check, Palette } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { selectDesign, useDesignPreview, type Design } from '../designPreview';
import './DesignPicker.css';

export const choices: [Design,string][] = [
  ['corte','Corte'],['prisma','Prisma'],['eclipse','Eclipse'],['classic','Clássico']
];

export function DesignPicker(){
  const selected = useDesignPreview() ?? 'classic';
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open,setOpen] = useState(false);
  useLayoutEffect(()=>{
    const el=menu.current!;
    el.setAttribute('popover','auto');
    const sync=()=>setOpen(el.matches(':popover-open'));
    el.addEventListener('toggle',sync);
    return ()=>el.removeEventListener('toggle',sync);
  },[]);
  return <>
    <button type="button" className="design-trigger" title="Temas" ref={trigger}
      aria-label="Temas" aria-expanded={open} aria-controls="design-list"
      onClick={()=>{
        const el=menu.current!;
        if(el.matches(':popover-open')) return el.hidePopover();
        const rect=trigger.current!.getBoundingClientRect();
        el.style.top=rect.bottom+8+'px';
        el.style.right=Math.max(8,innerWidth-rect.right)+'px';
        el.showPopover();
        el.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
      }}><Palette size={16}/><span>Temas</span></button>
    <div ref={menu} id="design-list" role="group" aria-label="Temas"
      onKeyDown={e=>{
        if(e.key==='Escape') trigger.current?.focus();
        const step=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;
        if(!step)return;
        e.preventDefault();
        const buttons=Array.from(e.currentTarget.querySelectorAll('button'));
        buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement)+step+buttons.length)%buttons.length].focus();
      }}>
      {choices.map(([id,name])=><button key={id} type="button" aria-pressed={id===selected}
        onClick={()=>{selectDesign(id);menu.current?.hidePopover();trigger.current?.focus()}}>
        <i data-swatch={id}/>{name}{selected===id && <Check size={15}/>}
      </button>)}
    </div>
  </>;
}
