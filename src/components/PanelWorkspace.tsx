import { hasAnyBlockingModal } from '../store/storeHelpers';
import { editLayers } from '../store/editLayers';
import { assignCommand } from './useCommandShortcuts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointer } from 'react';
import { GripHorizontal, X, Undo2 } from 'lucide-react';
import { useLayoutStore, names, redock, movePanel, type Group, type Side, type Panel, type Layout } from '../store/panelLayout';
import { useStudio, type Workspace } from '../store/illustration';
import { useHarmonyStore } from '../store/useHarmonyStore';
import './PanelWorkspace.css';

type Drop = {side:Side; target?:Panel;position?:'before'|'after';zone?:{left:number;top:number;width:number;height:number}; x:number; y:number};
const labels = {left:'Esquerda',right:'Direita',bottom:'Embaixo',float:'Flutuar'};
const clamp=(v:number,max:number,min=0)=>Math.max(min,Math.min(v,max));

function measureDivider(section:Element,side:Side,split:boolean){
  const vertical=split ? side==='bottom' : side!=='bottom';
  const axis=vertical?'width':'height';
  const size=section.getBoundingClientRect()[axis];
  const total=size+(split ? section.nextElementSibling?.getBoundingClientRect()[axis]??0 : 0);
  const min=split?Math.min(64,total/2):vertical?46:110;
  const max=split?total-min:Math.max(min,vertical?innerWidth*.42:innerHeight*.62);
  return {vertical,size,total,min,max,sign:split||side==='left'?1:-1};
}

function resizeDivider(layout:Layout,g:Group,next:Group|undefined,m:ReturnType<typeof measureDivider>,delta:number){
  const value=clamp(m.size+delta*m.sign,m.max,m.min);
  if(!next)return {...layout,[g.side]:value};
  if(!m.total||m.min===m.max)return layout;
  const key=m.vertical?'w':'h';
  const weight=g[key]+next[key];
  const part=weight*value/m.total;
  return {...layout,groups:layout.groups.map(a=>a===g?{...a,[key]:part}:a===next?{...a,[key]:weight-part}:a)};
}

function Divider({side,split,label,onPointerDown,resize}:{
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

function destination(x:number,y:number,id:Panel):Drop {
  const hit=document.elementsFromPoint(x,y).find(el=>el instanceof HTMLElement && el.matches('[data-group]') && el.dataset.group!==id) as HTMLElement|undefined;
  const target=hit?.dataset.group as Panel|undefined;
  if(hit&&target){
    const side=hit.dataset.side as Side;
    const {left,top,width,height}=hit.getBoundingClientRect();
    const across=side==='bottom';
    const ratio=across?(x-left)/width:(y-top)/height;
    const position=side==='float'?undefined:ratio<.28?'before':ratio>.65?'after':undefined;
    const zone={left,top,width,height};
    if(position){
      if(across){zone.width/=2;if(position==='after')zone.left+=zone.width}
      else{zone.height/=2;if(position==='after')zone.top+=zone.height}
    }
    return {side,target,position,zone,x,y};
  }
  const side=y>innerHeight-75?'bottom':x<72?'left':x>innerWidth-72?'right':'float';
  return {side,x,y};
}

function hint(d:Drop){
  if(!d.target)return labels[d.side];
  if(!d.position)return 'Aba com '+names[d.target];
  const before=d.position==='before';
  return (d.side==='bottom'?(before?'À esquerda de ':'À direita de '):(before?'Acima de ':'Abaixo de '))+names[d.target];
}

export function PanelWorkspace({workspace,focused,contents,children,notes}:{
  workspace:Workspace;focused:boolean;contents:Record<Panel,ReactNode>;children:ReactNode;notes:ReactNode;
}){
  const layout=useLayoutStore(s=>s[workspace]);
  useEffect(()=>{
    function group(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
          !(event.ctrlKey || event.metaKey) || event.key.toLowerCase()!=='g') return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable ||
          event.target.closest('input:not([type=range]),textarea,select,[role=textbox]'))) return;
      const state = useHarmonyStore.getState();
      if (state.showWelcome || hasAnyBlockingModal(state) ||
          document.querySelector('dialog[open],[aria-modal=true],[role=dialog],.modal-overlay,[data-layer-dragging]')) return;
      event.preventDefault();
      if (event.repeat) return;
      editLayers([...state.selectedLayerIds,state.activeLayerId],{group:'new'});
    }
    window.addEventListener('keydown',group);
    return ()=>window.removeEventListener('keydown',group);
  },[]);
  const {update,reveal}=useLayoutStore.getState();
  const [preview,setPreview]=useState<Drop>();
  const [large,maximize]=useState<Panel>();
  const [front,raise]=useState<Panel>();
  const focusAfterAction=useRef<Panel | 'view'>();
  useLayoutEffect(()=>{
    const target=focusAfterAction.current;
    if(!target)return;
    focusAfterAction.current=undefined;
    const selector=target==='view' ? '.menu-btn[data-action="view"]' : '[data-panel-tab="'+target+'"]';
    document.querySelector<HTMLButtonElement>(selector)?.focus();
  },[layout]);
  const [,refresh]=useState(0);
  useEffect(()=>{
    const resize=()=>refresh(n=>n+1);
    window.addEventListener('resize',resize);
    return ()=>window.removeEventListener('resize',resize);
  },[]);
  useEffect(()=>{
    maximize(undefined);
    return useHarmonyStore.subscribe((next,prev)=>{
      if(useStudio.getState().workspace===workspace && next.rightTab!==prev.rightTab)reveal(workspace,next.rightTab==='colour'?'color':next.rightTab);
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
    if(e.button!==0 || (kind!=='move'&&!e.isPrimary))return;
    const node=e.currentTarget as HTMLElement;
    const box=node.closest('section')!.getBoundingClientRect();
    const {clientX:x,clientY:y,pointerId}=e;
    const divider=kind==='rail'||kind==='split'?measureDivider(node.parentElement!,g.side,!!next):null;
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
      if(divider){
        update(workspace,()=>resizeDivider(layout,g,next,divider,divider.vertical?dx:dy),false);
      }else if(kind==='corner'){
        const groups=layout.groups.map(a=>a===g?{...a,w:clamp(box.width+dx,innerWidth-box.left,54),h:clamp(box.height+dy,innerHeight-box.top,95)}:a);
        update(workspace,()=>({...layout,groups}),false);
      }
    }
    function cancel(){end(new PointerEvent('pointercancel',{pointerId}))}
    function escape(e:KeyboardEvent){if(e.key==='Escape')cancel()}
    window.addEventListener('blur',cancel);
    window.addEventListener('keydown',escape,true);
    function end(p:PointerEvent){
      if(p.pointerId!==pointerId)return;
      window.removeEventListener('blur',cancel);
      window.removeEventListener('keydown',escape,true);
      window.removeEventListener('pointermove',move,true);
      window.removeEventListener('pointercancel',end,true);
      window.removeEventListener('pointerup',end,true);
      node.removeEventListener('lostpointercapture',end);
      setPreview(undefined);
      if(kind!=='move'){update(workspace,l=>p.type==='pointerup'?l:layout);return}
      if(p.type!=='pointerup')return;
      if(drop){
        const {side,target,position,x:px,y:py}=destination(p.clientX,p.clientY,id);
        maximize(undefined);
        update(workspace,l=>{
          const result=movePanel(l,id,side,px-Math.min(x-box.left,120),py-14,target,position);
          if((side==='left'||side==='right') && id!=='tools')result[side]=Math.max(246,l[side]);
          return result;
        });
        raise(id);
      }else reveal(workspace,id);
    }
    window.addEventListener('pointermove',move,true);
    window.addEventListener('pointerup',end,true);
    window.addEventListener('pointercancel',end,true);
    if(divider)node.addEventListener('lostpointercapture',end);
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
        const next=groups[i+1];
        return <section key={g.tabs.join('-')} data-single={tabs.length===1} data-group={id} data-side={side} aria-label={names[id]}
          className={'panel-unit'+(big?' expanded':'')+(compact?' compact':'')}
          onPointerDownCapture={()=>{if(floating)raise(id)}}
          style={big?{}:floating?{width:w,height:h,left:clamp(g.x,innerWidth-w),top:clamp(g.y,innerHeight-h,60),zIndex:front===id?49:48}:{flex:(bottom?g.w:g.h)+' 1 0%'}}>
          <div className="panel-handle" onContextMenu={assignCommand('panel:'+id)} onPointerDown={e=>gesture(e,g,id,'move')}
            onDoubleClick={()=>maximize(big?undefined:id)}>
            <div className="panel-labels">
              {tabs.map(t=><button type="button" key={t} data-panel-tab={t} onContextMenu={assignCommand('panel:'+t)} aria-pressed={t===id} aria-label={names[t]}
                title={names[t]+' · Clique direito para atribuir atalho · Arraste para mover · Clique duas vezes para '+(big?'restaurar':'ampliar')}
                onPointerDown={e=>{e.stopPropagation();gesture(e,g,t,'move')}}
                onClick={e=>{if(!e.detail)reveal(workspace,t)}}>
                {compact?<GripHorizontal size={14} aria-hidden="true"/>:names[t]}</button>)}
            </div>
            {floating&&!big&&<button type="button" className="panel-redock" title="Voltar ao encaixe" aria-label={'Reencaixar '+names[id]}
              onPointerDown={e=>e.stopPropagation()} onClick={e=>{
                if(!e.detail)focusAfterAction.current=id;
                update(workspace,l=>redock(l,id));
              }}><Undo2 size={14} aria-hidden="true"/></button>}
            {!compact&&<button type="button" className="panel-hide" aria-label={'Ocultar '+names[id]} title="Ocultar · Reabra em Exibir → Painéis"
              onPointerDown={e=>e.stopPropagation()} onClick={e=>{
                if(!e.detail)focusAfterAction.current=tabs.find(t=>t!==id)??'view';
                maximize(undefined);
                reveal(workspace,id,true);
              }}><X size={14} aria-hidden="true"/></button>}
          </div>
          <div className="panel-body">{contents[id]}</div>
          {!big&&floating&&<div className="panel-resize float" onPointerDown={e=>gesture(e,g,id,'corner')}/>}
          {!big&&!floating&&<Divider side={side} split={false}
            label={(bottom?'Altura':'Largura')+' do painel · '+names[id]}
            onPointerDown={e=>gesture(e,g,id,'rail')}
            resize={(m,d)=>update(workspace,()=>resizeDivider(layout,g,undefined,m,d))}/>}
          {!big&&!floating&&next&&<Divider side={side} split
            label={(bottom?'Largura':'Altura')+' de '+names[id]+' em relação a '+names[next.active]}
            onPointerDown={e=>gesture(e,g,id,'split',next)}
            resize={(m,d)=>update(workspace,()=>resizeDivider(layout,g,next,m,d))}/>}
        </section>;
      })}
    </div>
  }
  return <>
    <div className="workspace-main">{rail('left')}{children}{rail('right')}{notes}{rail('float')}</div>
    {rail('bottom')}
    {preview?.zone&&<div aria-hidden className="panel-zone panel-target" style={preview.zone}/>}
    {preview && !preview.target && preview.side!=='float' && <div aria-hidden className={'panel-zone zone-'+preview.side}/>}
    {preview&&<div className="panel-preview" style={{left:clamp(preview.x+12,innerWidth-160),top:clamp(preview.y+12,innerHeight-40)}}>
      {hint(preview)}</div>}
  </>;
}
