import { useEffect, useState, type ReactNode, type PointerEvent as ReactPointer } from 'react';
import { GripHorizontal, X } from 'lucide-react';
import { useLayoutStore, names, movePanel, type Group, type Side, type Panel } from '../store/panelLayout';
import { useStudio, type Workspace } from '../store/illustration';
import { useHarmonyStore } from '../store/useHarmonyStore';
import './PanelWorkspace.css';

type Drop = {side:Side; target?:Panel; x:number; y:number};
const labels = {left:'Esquerda',right:'Direita',bottom:'Embaixo',float:'Flutuar'};
const clamp=(v:number,max:number,min=0)=>Math.max(min,Math.min(v,max));

function destination(x:number,y:number,id:Panel):Drop {
  const hit=document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-group]');
  const target=hit?.dataset.group as Panel|undefined;
  const side=y>innerHeight-40?'bottom':x<36?'left':x>innerWidth-36?'right':null;
  if(side)return {side,x,y};
  if(hit && target && target!==id)return {side:hit.dataset.side as Side,target,x,y};
  return {side:'float',x,y};
}

export function PanelWorkspace({workspace,focused,contents,children,notes}:{
  workspace:Workspace;focused:boolean;contents:Record<Panel,ReactNode>;children:ReactNode;notes:ReactNode;
}){
  const layout=useLayoutStore(s=>s[workspace]);
  const {update,reveal}=useLayoutStore.getState();
  const [preview,setPreview]=useState<Drop>();
  const [large,maximize]=useState<Panel>();
  const [front,raise]=useState<Panel>();
  const [,refresh]=useState(0);
  useEffect(()=>{
    const resize=()=>refresh(n=>n+1);
    window.addEventListener('resize',resize);
    return ()=>window.removeEventListener('resize',resize);
  },[]);
  useEffect(()=>{
    maximize(undefined);
    return useHarmonyStore.subscribe((next,prev)=>{
      if(useStudio.getState().workspace===workspace && next.rightTab!==prev.rightTab)reveal(workspace,next.rightTab==='colour'?'color':'properties');
    });
  },[workspace,reveal]);
  useEffect(()=>{
    if(!large)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')maximize(undefined)};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[large]);

  useEffect(()=>{
    if(large && (layout.hidden.includes(large) || !layout.groups.some(g=>g.active===large)))maximize(undefined);
  },[layout,large]);

  function gesture(e:ReactPointer, g:Group, id:Panel, kind:'move'|'rail'|'split'|'corner',next?:Group){
    if(e.button!==0)return;
    const node=e.currentTarget as HTMLElement;
    const box=node.closest('section')!.getBoundingClientRect();
    const {clientX:x,clientY:y,pointerId}=e;
    const horizontal=g.side==='bottom';
    const adjacent=node.closest('section')!.nextElementSibling?.getBoundingClientRect();
    let drop:Drop|undefined;
    if(node.isConnected && node.hasPointerCapture(pointerId)===false && e.isTrusted)node.setPointerCapture(pointerId);
    function move(p:PointerEvent){
      if(p.pointerId!==pointerId)return;
      p.stopPropagation();
      const dx=p.clientX-x,dy=p.clientY-y;
      if(kind==='move'){
        if(!drop && Math.hypot(dx,dy)<5)return;
        drop=destination(p.clientX,p.clientY,id);
        setPreview(drop);
        return;
      }
      const l={...layout};
      if(kind==='rail'){
        if(g.side==='bottom')l.bottom=clamp(box.height-dy,innerHeight*.62,110);
        else if(g.side==='left')l.left=clamp(box.width+dx,innerWidth*.42,46);
        else l.right=clamp(box.width-dx,innerWidth*.42,46);
      }else if(kind==='corner'){
        l.groups=l.groups.map(a=>a===g?{...a,w:clamp(box.width+dx,innerWidth-box.left,54),h:clamp(box.height+dy,innerHeight-box.top,95)}:a);
      }else if(next && adjacent){
        const key=horizontal?'w':'h';
        const start=horizontal?box.width:box.height;
        const total=start+(horizontal?adjacent.width:adjacent.height);
        const weight=g[key]+next[key];
        const part=weight*clamp(start+(horizontal?dx:dy),total-64,64)/total;
        l.groups=l.groups.map(a=>a===g?{...a,[key]:part}:a===next?{...a,[key]:weight-part}:a);
      }
      update(workspace,()=>l,false);
    }
    function end(p:PointerEvent){
      if(p.pointerId!==pointerId)return;
      window.removeEventListener('pointermove',move,true);
      window.removeEventListener('pointercancel',end,true);
      window.removeEventListener('pointerup',end,true);
      setPreview(undefined);
      if(kind!=='move'){update(workspace,l=>l);return}
      if(p.type!=='pointerup')return;
      if(drop){
        const {side,target,x:px,y:py}=drop;
        maximize(undefined);
        update(workspace,l=>{
          const result=movePanel(l,id,side,px-Math.min(x-box.left,120),py-14,target);
          if(!target && (side==='left'||side==='right') && id!=='tools')result[side]=Math.max(246,l[side]);
          return result;
        });
        raise(id);
      }else reveal(workspace,id);
    }
    window.addEventListener('pointermove',move,true);
    window.addEventListener('pointerup',end,true);
    window.addEventListener('pointercancel',end,true);
  }
  function rail(side:Side){
    const groups=layout.groups.filter(g=>g.side===side&&g.tabs.some(t=>!layout.hidden.includes(t)));
    if(!groups.length)return null;
    const floating=side==='float', bottom=side==='bottom';
    return <div className={'panel-rail rail-'+side} style={{display:focused?'none':undefined,flexBasis:floating?undefined:layout[side]}}>
      {groups.map((g,i)=>{
        const tabs=g.tabs.filter(t=>!layout.hidden.includes(t));
        const id=tabs.includes(g.active)?g.active:tabs[0];
        const big=large===id;
        const w=clamp(g.w,innerWidth,48),h=clamp(g.h,innerHeight-68,80);
        const compact=tabs.length===1 && id==='tools';
        return <section key={g.tabs.join('-')} data-single={tabs.length===1} data-group={id} data-side={side}
          className={'panel-unit'+(big?' expanded':'')+(compact?' compact':'')}
          onPointerDownCapture={()=>{if(floating)raise(id)}}
          style={big?{}:floating?{width:w,height:h,left:clamp(g.x,innerWidth-w),top:clamp(g.y,innerHeight-h,60),zIndex:front===id?49:48}:{flex:(bottom?g.w:g.h)+' 1 0%'}}>
          <div className="panel-handle" onPointerDown={e=>gesture(e,g,id,'move')}
            onDoubleClick={()=>maximize(big?undefined:id)}>
            {tabs.map(t=><button key={t} aria-pressed={t===id} aria-label={names[t]}
              title={names[t]+' · Arraste para mover · Clique duas vezes para '+(big?'restaurar':'ampliar')}
              onPointerDown={e=>{e.stopPropagation();gesture(e,g,t,'move')}}
              onClick={e=>{if(!e.detail)reveal(workspace,t)}}>
              {compact?<GripHorizontal size={14}/>:names[t]}</button>)}
            {!compact&&<button className="panel-hide" aria-label={'Ocultar '+names[id]} title="Ocultar · Reabra em Layout"
              onPointerDown={e=>e.stopPropagation()} onClick={()=>{maximize(undefined);reveal(workspace,id,true)}}><X size={13}/></button>}
          </div>
          <div className="panel-body">{contents[id]}</div>
          {!big&&<div className={'panel-resize '+side} onPointerDown={e=>gesture(e,g,id,floating?'corner':'rail')}/>}
          {!big&&!floating&&groups[i+1]&&<div className={'panel-resize '+(bottom?'left':'split')} onPointerDown={e=>gesture(e,g,id,'split',groups[i+1])}/>}
        </section>;
      })}
    </div>
  }
  return <>
    <div className="workspace-main">{rail('left')}{children}{rail('right')}{notes}{rail('float')}</div>
    {rail('bottom')}
    {preview && !preview.target && preview.side!=='float' && <div aria-hidden className={'panel-zone zone-'+preview.side}/>}
    {preview&&<div className="panel-preview" style={{left:clamp(preview.x+12,innerWidth-160),top:clamp(preview.y+12,innerHeight-40)}}>
      {preview.target?'Agrupar com '+names[preview.target]:labels[preview.side]}</div>}
  </>;
}
