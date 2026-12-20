import React,{useRef} from 'react';
import type {RefItem} from './types';
import './BoardTools.css';

type Change=(item:RefItem)=>void;
export function Checklist({item,change}:{item:RefItem;change:Change}){
  const tasks=item.tasks??[];
  const body=useRef<HTMLDivElement>(null);
  function add(){
    change({...item,tasks:[...tasks,{text:'',done:false}]});
    requestAnimationFrame(()=>body.current?.querySelector<HTMLInputElement>('label:last-of-type input[type=text]')?.focus());
  }
  return <div className="ref-checklist" ref={body}>
    <strong>Lista · {tasks.filter(t=>t.done).length}/{tasks.length}</strong>
    <div onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
      {tasks.map((t,i)=><label key={i}>
        <input type="checkbox" aria-label="Concluída" checked={t.done}
          onChange={()=>change({...item,tasks:tasks.map((v,k)=>i===k?{...v,done:!v.done}:v)})}/>
        <input type="text" placeholder="Tarefa" value={t.text} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)add()}}
          onChange={e=>change({...item,tasks:tasks.map((v,k)=>i===k?{...v,text:e.target.value}:v)})}/>
        <button title="Excluir tarefa" onClick={()=>change({...item,tasks:tasks.filter((_,k)=>i!==k)})}>×</button>
      </label>)}
      <button onClick={add}>+ Tarefa</button>
    </div>
  </div>
}

function edge(a:RefItem,b:RefItem){
  const x=a.x+a.w/2,y=a.y+a.h/2;
  const dx=b.x+b.w/2-x,dy=b.y+b.h/2-y;
  const angle=(a.rotation||0)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const k=1/Math.max(1,Math.abs(dx*c+dy*s)*2/a.w,Math.abs(dy*c-dx*s)*2/a.h);
  return [x+k*dx,y+k*dy];
}

export function Connections({items}:{items:RefItem[]}){
  const byId=new Map(items.map(it=>[it.id,it]));
  return <svg width="1" height="1" style={{position:'absolute',overflow:'visible',pointerEvents:'none',zIndex:2}}>
    <defs><marker id="ref-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M0 0L10 5L0 10Z" fill="#90aaff"/></marker></defs>
    {items.map(a=>a.links?.map(id=>{
      const b=byId.get(id);
      if(!b)return null;
      const [x,y]=edge(a,b),[u,v]=edge(b,a);
      return <line key={a.id+id} x1={x} y1={y} x2={u} y2={v} stroke="#90aaff" strokeWidth={3} markerEnd="url(#ref-arrow)"/>;
    }))}
  </svg>;
}

export function InkSurface({zoom,pan,finish}:{zoom:number;pan:{x:number;y:number};finish:(item:RefItem,points:[number,number][])=>void}){
  const path=useRef<SVGGElement>(null);
  const points=useRef<[number,number][]>([]);
  const sample=(e:React.PointerEvent<SVGSVGElement>)=>{
    const r=e.currentTarget.getBoundingClientRect();
    const x=(e.clientX-r.left-pan.x)/zoom,y=(e.clientY-r.top-pan.y)/zoom;
    const p=points.current,last=p.at(-1);
    if(last&&Math.hypot(x-last[0],y-last[1])*zoom<1)return;
    p.push([x,y]);
    // Bound the preview path rebuilt for each pointer sample.
    const g=path.current;
    if(!g)return;
    if(p.length===1||p.length%64===2&&p.length>64)g.append(document.createElementNS('http://www.w3.org/2000/svg','path'));
    const start=Math.max(0,Math.floor((p.length-2)/64)*64);
    g.lastElementChild?.setAttribute('d','M'+p.slice(start).join('L'));
  };
  return <svg style={{position:'absolute',inset:0,width:'100%',height:'100%',touchAction:'none',cursor:'crosshair',zIndex:4}}
    onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return;
      e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);points.current=[];sample(e);
    }}
    onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))sample(e)}}
    onPointerCancel={()=>{points.current=[];path.current?.replaceChildren()}}
    onPointerUp={e=>{
      if(!e.currentTarget.hasPointerCapture(e.pointerId)||!points.current.length)return;
      sample(e);
      const p=points.current;
      let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;
      for(const [u,v] of p){x=Math.min(x,u);y=Math.min(y,v);r=Math.max(r,u);b=Math.max(b,v)}
      x-=3;y-=3;
      if(p.length===1)p.push([p[0][0]+.01,p[0][1]]);
      const w=r-x+3,h=b-y+3;
      finish({id:crypto.randomUUID(),kind:'drawing',x,y,w,h,ink:'M'+p.map(([u,v])=>[(u-x)/w*1000,(v-y)/h*1000].map(n=>n.toFixed(2))).join('L')},p);
      points.current=[];path.current?.replaceChildren();
    }}>
    <g ref={path} transform={'translate('+pan.x+' '+pan.y+') scale('+zoom+')'} fill="none" stroke="#ff8368" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
}
