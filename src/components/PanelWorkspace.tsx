import { hasAnyBlockingModal } from '../store/storeHelpers';
import { editLayers } from '../store/editLayers';
import { assignCommand } from './useCommandShortcuts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointer } from 'react';
import { useCorteInspector } from './useCorteInspector';
import { GripHorizontal, X, Undo2, Pin, Settings } from 'lucide-react';
import { useLayoutStore, redock, movePanel } from '../store/panelLayout';
import {
  columnWidth, group as panelGroup, isToolsGroup, names, resolveDrop, sideColumns, widthKey,
  type ColumnKind, type DropContext, type DropHit, type Group, type Layout,
  type Panel, type Rect, type Side,
} from '../store/panelDock';
import { PanelDragPreview, type PanelDrag } from './PanelDragPreview';
import { Divider, measureDivider, resizeDivider } from './PanelDivider';
import { useStudio, type Workspace } from '../store/illustration';
import { useHarmonyStore } from '../store/useHarmonyStore';
import './PanelWorkspace.css';
import { CompactProperties } from './rightpanel/PropertyOptions';
import { CorteShelf } from './rightpanel/CorteSample';
import { CorteZoom } from './CorteZoom';
import { useCorteLayout } from './useCorteLayout';

const clamp=(v:number,max:number,min=0)=>Math.max(min,Math.min(v,max));

function rectOf(selector:string):Rect|undefined {
  const node=document.querySelector(selector);
  if(!node)return undefined;
  const {left,top,width,height}=node.getBoundingClientRect();
  return {left,top,width,height};
}

// Snapshot the dock geometry once per drag: the layout cannot change while
// dragging, so the destination placeholder stays stable under the cursor.
function dropContext(layout:Layout,g:Group,id:Panel,grabX:number):DropContext {
  const shape=g.tabs.length===1?g:panelGroup(id,'float');
  return {
    viewport:{width:innerWidth,height:innerHeight},
    main:rectOf('.workspace-main')??{left:0,top:60,width:innerWidth,height:innerHeight-84},
    columns:{
      leftTools:rectOf('[data-column="left-tools"]'),
      leftPanels:rectOf('[data-column="left-panels"]'),
      rightPanels:rectOf('[data-column="right-panels"]'),
      rightTools:rectOf('[data-column="right-tools"]'),
      bottom:rectOf('[data-column="bottom-panels"]'),
    },
    widths:{
      left:columnWidth(layout,'left','tools'),
      dockLeft:columnWidth(layout,'left','panels'),
      right:columnWidth(layout,'right','panels'),
      bottom:layout.bottom,
    },
    ghost:{
      width:clamp(shape.w,innerWidth-16,48),
      height:clamp(shape.h,innerHeight-84,80),
      grabX:clamp(grabX,120),
      grabY:14,
    },
  };
}

function destination(x:number,y:number,id:Panel,ctx:DropContext){
  const node=document.elementsFromPoint(x,y).find(el=>el instanceof HTMLElement && el.matches('[data-group]')) as HTMLElement|undefined;
  const hit:DropHit|undefined=node&&{
    id:node.dataset.group as Panel,
    side:node.dataset.side as Side,
    tabs:(node.dataset.tabs??node.dataset.group!).split(',') as Panel[],
    rect:(()=>{const {left,top,width,height}=node.getBoundingClientRect();return {left,top,width,height}})(),
  };
  return resolveDrop(x,y,id,hit,ctx);
}

export function PanelWorkspace({workspace,focused,contents,children,notes}:{
  workspace:Workspace;focused:boolean;contents:Record<Panel,ReactNode>;children:ReactNode;notes:ReactNode;
}){
  const corte = useCorteLayout(workspace);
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
  const [preview,setPreview]=useState<PanelDrag>();
  const [large,maximize]=useState<Panel>();
  const inspector = useCorteInspector(corte && !large);
  const pair = corte && !useLayoutStore.getState().active && layout.groups.find(g => g.side==='right' &&
    g.tabs.length===2 && g.tabs.includes('properties') && g.tabs.includes('navigator'));
  const showing = pair && !layout.hidden.includes('properties') &&
    (pair.active==='properties' || layout.hidden.includes('navigator'));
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
    const box=(kind==='rail'?node.parentElement!:node.closest('section')!).getBoundingClientRect();
    const {clientX:x,clientY:y,pointerId}=e;
    const divider=kind==='rail'||kind==='split'?measureDivider(node.parentElement!,g.side,!!next):null;
    const key=widthKey(g.side,(g.side==='left'||g.side==='right')&&isToolsGroup(g)?'tools':'panels');
    let drop:PanelDrag|undefined;
    let ctx:DropContext|undefined;
    if(node.isConnected && node.hasPointerCapture(pointerId)===false && e.isTrusted)node.setPointerCapture(pointerId);
    function move(p:PointerEvent){
      if(p.pointerId!==pointerId)return;
      p.stopPropagation();
      const dx=p.clientX-x,dy=p.clientY-y;
      if(kind==='move'){
        if(!drop && Math.hypot(dx,dy)<5)return;
        ctx??=dropContext(layout,g,id,x-box.left);
        drop={...destination(p.clientX,p.clientY,id,ctx),id};
        setPreview(drop);
        return;
      }
      if(divider){
        update(workspace,()=>resizeDivider(layout,g,next,divider,divider.vertical?dx:dy,key),false);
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
      if(drop&&ctx){
        const {side,target,position,x:px,y:py}=destination(p.clientX,p.clientY,id,ctx);
        maximize(undefined);
        update(workspace,l=>movePanel(l,id,side,px-Math.min(x-box.left,120),py-14,target,position));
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
    const {tools,panels}=sideColumns(groups,side);
    // The toolbar keeps its own outermost column; panels dock in the column
    // beside it instead of stacking into (and stretching) the tool rail.
    const columns:{kind:ColumnKind;groups:Group[]}[]=side==='left'
      ? [{kind:'tools',groups:tools},{kind:'panels',groups:panels}]
      : side==='right'
      ? [{kind:'panels',groups:panels},{kind:'tools',groups:tools}]
      : [{kind:'panels',groups}];
    return <>{columns.filter(c=>c.groups.length).map(c=>column(side,c.kind,c.groups))}</>;
  }
  function column(side:Side,kind:ColumnKind,groups:Group[]){
    const floating=side==='float', bottom=side==='bottom';
    const key=widthKey(side,kind);
    return <div key={kind} data-column={side+'-'+kind}
      data-brush-shelf={corte && bottom && groups.length===1 && groups[0].tabs.length===1 && groups[0].active==='brushes' || undefined} className={'panel-rail rail-'+side+' rail-'+kind}
      style={{display:focused?'none':undefined,flexBasis:floating?undefined:columnWidth(layout,side,kind)}}>
      {groups.map((g,i)=>{
        const tabs=g.tabs.filter(t=>!layout.hidden.includes(t));
        const id=tabs.includes(g.active)?g.active:tabs[0];
        const big=large===id;
        const w=clamp(g.w,innerWidth,48),h=clamp(g.h,innerHeight-68,80);
        const compact=tabs.length===1 && id==='tools';
        const next=groups[i+1];
        const shelf=corte && bottom && id==='brushes' && tabs.length===1 && !big;
        return <section key={g.tabs.join('-')} data-single={tabs.length===1} data-group={id} data-tabs={tabs.join(',')} data-side={side}
          data-dragging={preview&&tabs.includes(preview.id)?true:undefined} aria-label={names[id]}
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
            {pair===g && id==='properties' && <button type="button" className="corte-pin"
              title={inspector.pinned?'Desafixar propriedades':'Manter propriedades ao trocar de ferramenta'}
              aria-label="Fixar propriedades" aria-pressed={inspector.pinned}
              onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
              onClick={()=>inspector.pin(!inspector.pinned)}><Pin size={14}/></button>}
            {floating&&!big&&<button type="button" className="panel-redock" title="Voltar ao encaixe" aria-label={'Reencaixar '+names[id]}
              onPointerDown={e=>e.stopPropagation()} onClick={e=>{
                if(!e.detail)focusAfterAction.current=id;
                update(workspace,l=>redock(l,id));
              }}><Undo2 size={14} aria-hidden="true"/></button>}
            {!compact&&<button type="button" className="panel-hide" aria-label={'Ocultar '+names[id]} title="Ocultar · Reabra em Exibir → Painéis"
              onPointerDown={e=>e.stopPropagation()} onClick={e=>{
                if(!e.detail)focusAfterAction.current=tabs.find(t=>t!==id)??'view';
                maximize(undefined);
                if(pair===g && id==='properties') inspector.pin(false);
                reveal(workspace,id,true);
              }}><X size={14} aria-hidden="true"/></button>}
          </div>
          <div className="panel-body">{shelf?<CorteShelf.Provider value>{contents[id]}</CorteShelf.Provider>:contents[id]}</div>
          {shelf && pair && <button type="button" className="corte-settings" title="Propriedades da ferramenta"
            aria-label="Propriedades da ferramenta" aria-expanded={!!showing}
            onClick={()=>{
              if(showing) inspector.pin(false);
              reveal(workspace,showing?'navigator':'properties');
            }}><Settings size={18}/></button>}
          {shelf && <CorteZoom />}
          {!big&&floating&&<div className="panel-resize float" onPointerDown={e=>gesture(e,g,id,'corner')}/>}
          {!big&&!floating&&next&&<Divider side={side} split
            label={(bottom?'Largura':'Altura')+' de '+names[id]+' em relação a '+names[next.active]}
            onPointerDown={e=>gesture(e,g,id,'split',next)}
            resize={(m,d)=>update(workspace,()=>resizeDivider(layout,g,next,m,d,key))}/>}
        </section>;
      })}
      {!floating && !groups.some(g=>large && g.tabs.includes(large)) &&
        <Divider side={side} split={false}
          label={bottom?'Altura da faixa inferior':kind==='tools'?'Largura das ferramentas':
            side==='right'?'Largura da coluna direita':'Largura da coluna esquerda'}
          onPointerDown={e=>gesture(e,groups[0],groups[0].active,'rail')}
          resize={(m,d)=>update(workspace,()=>resizeDivider(layout,groups[0],undefined,m,d,key))}/>}
    </div>
  }
  return <>
    <CompactProperties.Provider value={corte}>
    <div className="workspace-main">{rail('left')}{children}{rail('right')}{notes}{rail('float')}</div>
    {rail('bottom')}
    </CompactProperties.Provider>
    {preview&&<PanelDragPreview drag={preview}/>}
  </>;
}
