import { useLayoutEffect, useRef, type PointerEvent as ReactPointer } from 'react';
import type { Group, Layout, Side, WidthKey } from '../store/panelDock';

const clamp=(v:number,max:number,min=0)=>Math.max(min,Math.min(v,max));

// Resize handle between a dock column/row and its neighbour, or between two
// stacked panels of the same column (split). Pointer drag is handled by the
// workspace gesture; keyboard resizing lives here.
export function measureDivider(section:Element,side:Side,split:boolean){
  const vertical=split ? side==='bottom' : side!=='bottom';
  const axis=vertical?'width':'height';
  const size=section.getBoundingClientRect()[axis];
  const total=size+(split ? section.nextElementSibling?.getBoundingClientRect()[axis]??0 : 0);
  // A single horizontal brush shelf is shorter than the timeline.
  const shelf=side==='bottom' && section.parentElement?.hasAttribute('data-brush-shelf');
  const min=split?Math.min(64,total/2):vertical?46:shelf?72:110;
  const max=split?total-min:Math.max(min,vertical?innerWidth*.42:innerHeight*.62);
  return {vertical,size,total,min,max,sign:split||side==='left'?1:-1};
}

export function resizeDivider(layout:Layout,g:Group,next:Group|undefined,m:ReturnType<typeof measureDivider>,delta:number,key:WidthKey){
  const value=clamp(m.size+delta*m.sign,m.max,m.min);
  if(!next)return {...layout,[key]:value};
  if(!m.total||m.min===m.max)return layout;
  const axis=m.vertical?'w':'h';
  const weight=g[axis]+next[axis];
  const part=weight*value/m.total;
  return {...layout,groups:layout.groups.map(a=>a===g?{...a,[axis]:part}:a===next?{...a,[axis]:weight-part}:a)};
}

export function Divider({side,split,label,onPointerDown,resize}:{
  side:Side;split:boolean;label:string;onPointerDown:(e:ReactPointer)=>void;
  resize:(measurement:ReturnType<typeof measureDivider>,delta:number)=>void;
}){
  const ref=useRef<HTMLDivElement>(null);
  const vertical=split?side==='bottom':side!=='bottom';
  useLayoutEffect(()=>{
    const node=ref.current!;
    const section=node.parentElement!;
    const sync=()=>{
      const m=measureDivider(section,side,split);
      const value=Math.round(m.size);
      node.setAttribute('aria-valuemin',String(Math.min(value,Math.round(m.min))));
      node.setAttribute('aria-valuemax',String(Math.max(value,Math.round(m.max))));
      node.setAttribute('aria-valuenow',String(value));
      node.setAttribute('aria-valuetext',value+' pixels');
    };
    const observer=new ResizeObserver(sync);
    observer.observe(section);
    if(split&&section.nextElementSibling)observer.observe(section.nextElementSibling);
    window.addEventListener('resize',sync);
    sync();
    return ()=>{observer.disconnect();window.removeEventListener('resize',sync)};
  },[side,split,label]);
  const title=label+' · Arraste ou use as setas · Shift para ajuste fino';
  return <div ref={ref} role="separator" tabIndex={0} aria-label={label} title={title}
    aria-orientation={vertical?'vertical':'horizontal'}
    className={'panel-resize '+(split?(vertical?'left':'split'):side)}
    onPointerDown={onPointerDown}
    onKeyDown={e=>{
      if(e.altKey||e.ctrlKey||e.metaKey)return;
      const m=measureDivider(e.currentTarget.parentElement!,side,split);
      const step=e.shiftKey?1:8;
      let delta:number;
      if(e.key===(vertical?'ArrowLeft':'ArrowUp'))delta=-step;
      else if(e.key===(vertical?'ArrowRight':'ArrowDown'))delta=step;
      else if(e.key==='Home'||e.key==='End')delta=((e.key==='Home'?m.min:m.max)-m.size)*m.sign;
      else return;
      e.preventDefault();
      e.stopPropagation();
      resize(m,delta);
    }}/>;
}

