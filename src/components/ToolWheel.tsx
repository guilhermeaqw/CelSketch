import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronUp, ChevronDown, Plus, Settings2, X, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { preference, remember, useStudio } from '../store/illustration';
import { currentSceneCommands } from '../commands/harmonyCommands';
import { normalizeWheels, wheelActions, wheelCatalog, type Wheel, type WheelSettings } from '../utils/toolWheels';
import './toolWheel.css';

export interface WheelOrigin {
  x: number; y: number; pointerId?: number;
  heldKey?: { code:string; key:string; cursor:()=>{x:number;y:number} | null };
}
function point(radius:number, degrees:number) {
  const angle = degrees * Math.PI/180;
  return [150 + Math.sin(angle)*radius, 150 - Math.cos(angle)*radius];
}
function sector(index:number, count:number) {
  const step = 360/count;
  const start = step*(index-.5)+1, end = step*(index+.5)-1;
  const arc = step-2 > 180 ? 1 : 0;
  return `M ${point(143,start)} A 143 143 0 ${arc} 1 ${point(143,end)} L ${point(62,end)} A 62 62 0 ${arc} 0 ${point(62,start)} Z`;
}

export function ToolWheel({ origin, onClose }: { origin:WheelOrigin; onClose:()=>void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const workspace = useStudio(s=>s.workspace);
  const [execute] = useState(currentSceneCommands);
  const [settings,setSettings] = useState(() =>
    normalizeWheels(preference<Partial<WheelSettings>>('wheels.v1', {}))
  );
  const wheel = settings.wheels.find(w=>w.id===settings.active[workspace])!;
  const [editing,setEditing] = useState(false);
  const [page,setPage] = useState(0);
  const [hover,setHover] = useState<string>();
  const [newName,setNewName] = useState<string | null>(null);
  const pages = Math.max(1,Math.ceil(wheel.items.length/8));
  const visiblePage = Math.min(page,pages-1);
  const items = wheel.items.slice(visiblePage*8,visiblePage*8+8);
  const held = !!origin.heldKey || origin.pointerId!==undefined;
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useLayoutEffect(()=>{
    if(!held || editing) return;
    const cancel=()=>onClose();
    const release=(x:number,y:number)=>{
      // At window edges the clamped wheel can place a sector under a stationary cursor.
      const target=Math.hypot(x-origin.x,y-origin.y)>5
        ? document.elementFromPoint(x,y)?.closest('[data-wheel-action]') : null;
      const id=target?.getAttribute('data-wheel-action');
      const action=target && id && dialog.current?.contains(target) && items.includes(id)
        ? wheelCatalog.get(id) : undefined;
      onClose();
      if(action) execute(action);
    };
    const finish=(e:PointerEvent)=>{
      if(e.pointerId!==origin.pointerId) return;
      if(e.type==='pointerup' && e.button===2) release(e.clientX,e.clientY);
      else cancel();
    };
    const key=origin.heldKey;
    if(key){
      const keyUp=(e:KeyboardEvent)=>{
        const matches=key.code && e.code ? key.code===e.code : key.key===e.key.toLowerCase();
        if(!matches) return;
        e.preventDefault();
        const cursor=key.cursor();
        if(cursor) release(cursor.x,cursor.y);
        else cancel();
      };
      window.addEventListener('keyup',keyUp,true);
      window.addEventListener('blur',cancel);
      return ()=>{
        window.removeEventListener('keyup',keyUp,true);
        window.removeEventListener('blur',cancel);
      };
    }
    window.addEventListener('pointerup',finish,true);
    window.addEventListener('pointercancel',finish,true);
    window.addEventListener('blur',cancel);
    return ()=>{
      window.removeEventListener('pointerup',finish,true);
      window.removeEventListener('pointercancel',finish,true);
      window.removeEventListener('blur',cancel);
    };
  },[origin,held,editing,items,execute,onClose]);
  function save(next:WheelSettings) {
    remember('wheels.v1',next);
    setSettings(next);
  }
  function update(w:Wheel) {
    save({...settings,wheels:settings.wheels.map(old=>old.id===w.id?w:old)});
  }
  function select(id:string, wheels=settings.wheels) {
    save({wheels,active:{...settings.active,[workspace]:id}});
    setHover(undefined); setPage(0);
  }
  function reorder(index:number,step:number) {
    const next=wheel.items.slice();
    [next[index],next[index+step]]=[next[index+step],next[index]];
    update({...wheel,items:next});
  }
  function createWheel() {
    if(!newName?.trim()) return;
    const added={id:crypto.randomUUID(),name:newName.trim(),items:[]};
    select(added.id,[...settings.wheels,added]); setNewName(null);
  }
  const builtin = wheel.id==='drawing'||wheel.id==='animation';
  return <dialog ref={dialog} aria-label={editing?'Personalizar menu radial':'Menu radial'} className={'wheel-dialog '+(editing?'wheel-editor':'wheel-popup')}
    style={editing?undefined:{left:`clamp(0px, calc(${origin.x}px - var(--wheel-size)/2), calc(100vw - var(--wheel-size)))`,
      top:`clamp(0px, calc(${origin.y}px - var(--wheel-size)/2), calc(100vh - var(--wheel-size)))`}}
    onContextMenu={e=>{if(!editing){e.preventDefault();if(origin.pointerId===undefined)onClose();}}}
    onCancel={e=>{e.preventDefault();onClose();}} onKeyDown={e=>{
      e.stopPropagation();
      if(origin.heldKey && e.repeat && !editing) e.preventDefault();
    }}
    onPointerDown={e=>{if(e.target===dialog.current){const r=dialog.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}}>
    {editing ? <>
      <header><strong>Menus radiais</strong><button title="Fechar" onClick={onClose}><X size={16}/></button></header>
      <div className="wheel-row"><select aria-label="Modelo ativo" value={wheel.id} onChange={e=>{select(e.target.value);setNewName(null);}}>{settings.wheels.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <button title="Criar modelo" onClick={()=>setNewName('')}><Plus size={16}/></button>
        {!builtin && <button title="Excluir modelo" onClick={()=>{
          if(!window.confirm('Excluir o modelo “'+wheel.name+'”?'))return;
          const active={...settings.active};
          if(active.illustration===wheel.id)active.illustration='drawing';
          if(active.animation===wheel.id)active.animation='animation';
          save({active,wheels:settings.wheels.filter(w=>w.id!==wheel.id)});setPage(0);
        }}><Trash2 size={15}/></button>}
      </div>
      {newName!==null && <form className="wheel-row" onSubmit={e=>{e.preventDefault();createWheel();}}><input autoFocus aria-label="Nome do novo modelo" placeholder="Nome do modelo" maxLength={40} value={newName} onChange={e=>setNewName(e.target.value)}/><button disabled={!newName.trim()}>Criar</button></form>}
      <div className="wheel-items">{wheel.items.map((id,index)=>{
        const item=wheelCatalog.get(id)!;
        return <div className="wheel-row" key={id}><item.icon size={16}/><span>{item.label}</span>
          <button title={'Mover para cima · '+item.label} disabled={!index} onClick={()=>reorder(index,-1)}><ChevronUp size={14}/></button>
          <button title={'Mover para baixo · '+item.label} disabled={index===wheel.items.length-1} onClick={()=>reorder(index,1)}><ChevronDown size={14}/></button>
          <button title={'Remover · '+item.label} onClick={()=>update({...wheel,items:wheel.items.filter(i=>i!==id)})}><X size={14}/></button></div>;
      })}</div>
      <div className="wheel-row"><select aria-label="Adicionar ferramenta" value="" disabled={wheel.items.length===wheelActions.length} onChange={e=>update({...wheel,items:[...wheel.items,e.target.value]})}>
        <option value="" disabled>Adicionar ferramenta…</option>{wheelActions.filter(a=>!wheel.items.includes(a.id)).map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select>
        <button onClick={()=>{setEditing(false);setHover(undefined);}}>Usar roda</button></div>
    </> : <>
      <svg viewBox="0 0 300 300" aria-label={wheel.name} onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
        {items.map((id,i)=>{
          const a=wheelCatalog.get(id)!;
          const [x,y]=point(99,i*360/items.length);
          const run=()=>{onClose();execute(a);};
          return <g key={id} data-wheel-action={id} tabIndex={held?-1:0} role="button" aria-label={a.label} onPointerLeave={()=>setHover(undefined)} onPointerEnter={()=>setHover(a.label)} onFocus={()=>{if(!held)setHover(a.label);}}
            onClick={run} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();run();}}}>
            <title>{a.label}</title><path d={sector(i,items.length)}/><a.icon x={x-12} y={y-12} width={24} height={24} pointerEvents="none"/></g>;
        })}
      </svg>
      <div className="wheel-hub"><button title="Escolher ou personalizar modelo" onClick={()=>{setEditing(true);setHover(undefined);}}>
        <Settings2 size={15}/><span>{hover??wheel.name}</span>
        {held && <small>{hover?'Solte para usar':'Aponte e solte'}</small>}</button>
        {pages>1 && <div className="wheel-pages"><button title="Página anterior" onClick={()=>{setPage((visiblePage+pages-1)%pages);setHover(undefined);}}><ChevronLeft size={13}/></button>{visiblePage+1}/{pages}<button title="Próxima página" onClick={()=>{setPage((visiblePage+1)%pages);setHover(undefined);}}><ChevronRight size={13}/></button></div>}
      </div>
    </>}
  </dialog>;
}

