import { stampChannels } from '../utils/stampLibrary';
import { StampControls, slotY } from './StampControls';
import { dryGraph,dryPreset } from '../utils/dryBrushes';
import { operations, type Operation } from '../utils/brushProgram';
import { sumiPositions } from '../utils/sumiGraph';
import { AddBrushNode } from './AddBrushNode';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trash2, GripVertical, Link2, RotateCcw, Workflow, X } from 'lucide-react';
import { useGraph, depends, removeNode, type BrushNode, usePressureCurve } from '../store/pressureCurves';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { preference, remember } from '../store/illustration';
import { brushLabel } from '../utils/brushCatalog';
import type { BrushPresetId, Point } from '../types/harmony';
import { CurveEditor } from './CurveEditor';
import { BrushStrokeThumbnail } from './rightpanel/BrushGalleryTab';
import './BrushNodes.css';

const key='brushNodes.positions.v1';
const initial=[{x:22,y:185},{x:245,y:22},{x:245,y:263},{x:574,y:120},{x:574,y:343}];
const widths=[148,244,244,230,230];
function load(){
  const positions=preference(key,initial);
  if(Array.isArray(positions)&&positions.length===4){
    if(positions.every((p,i)=>p?.x===initial[i].x&&p?.y===(i===3?157:initial[i].y)))return initial;
    const free=[initial[4],{x:15,y:350},{x:15,y:10},{x:580,y:10}].find(q=>
      positions.every((p,i)=>p&&(p.x+widths[i]<q.x||p.x>q.x+230||p.y+[80,210,240,190][i]<q.y||p.y>q.y+158)));
    if(!free)return initial;
    positions.push(free);
  }
  return Array.isArray(positions)&&positions.length===5&&positions.every((p,i)=>p&&
    Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x+widths[i]<=830&&p.y<=(i===4?360:320))?positions:initial;
}
function wire(a:Point,b:Point){
  if(a.x>b.x && a.y-b.y>130){
    const y=a.y-39;
    return 'M'+a.x+' '+a.y+' q20 0 20 -16 V'+(y+12)+' q0 -12 -12 -12 H'+(b.x-10)+' q-12 0 -12 -12 V'+(b.y+12)+' q0 -12 22 -12';
  }
  const reach=Math.max(52,Math.abs(b.x-a.x)/2);
  return 'M'+a.x+' '+a.y+' C'+(a.x+reach)+' '+a.y+' '+(b.x-reach)+' '+b.y+' '+b.x+' '+b.y;
}
function NodeParameter({label,value,update,min=0,max=100,step=1,unit='%',mix=false}:{
  label:string;value:number;update:(n:number)=>void;min?:number;max?:number;step?:number;unit?:string;mix?:boolean;
}){
  const [draft,setDraft]=useState<string|null>(null);
  const format=(n:number)=>n.toFixed(step===1?0:1).replace('.',',');
  const name=label+' em '+(unit==='%'?'porcentagem':unit);
  return <div className="route node-parameter">
    <span>{mix?'A '+(100-value)+'%':label}</span>
    <input type="range" aria-label={name} min={min} max={max} step={step} value={value}
      onChange={e=>update(e.target.valueAsNumber)}/>
    {mix&&<span>B</span>}
    <input type="text" inputMode={step===1?'numeric':'decimal'} aria-label={name+' · valor exato'}
      value={draft??format(value)} title={label+' ('+format(min)+' – '+format(max)+' '+unit+')'}
      onFocus={e=>e.currentTarget.select()}
      onChange={e=>{
        const text=e.currentTarget.value;
        if((step===1?/^\d{0,3}$/:/^\d{0,3}([.,]\d?)?$/).test(text))setDraft(text);
      }}
      onKeyDown={e=>{
        if(e.key==='Escape'&&draft!==null){
          e.preventDefault();
          setDraft(null);
        }else if(e.key==='Enter'){
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={()=>{
        if(draft!==null&&/\d/.test(draft)){
          const next=Math.max(min,Math.min(max,Number(draft.replace(',','.'))));
          if(next!==value)update(next);
        }
        setDraft(null);
      }}/>
    <span>{unit}</span>
  </div>;
}

export default function BrushNodes({preset,erase,close}:{preset:BrushPresetId;erase:boolean;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const {graph,save,id}=useGraph(preset,erase);
  const {outputs,nodes}=graph;
  const numeric=(id:number)=>Number.isInteger(id)&&id>=0&&id<nodes.length+3&&nodes[id-3]?.kind!=='stamp';
  const stamps=nodes.flatMap((n,i)=>n.kind==='stamp'?[i+3]:[]);
  const stack=[graph.stamp,...(graph.overlays??[])].filter((id,i,all):id is number=>
    id!==undefined&&stamps.includes(id)&&all.indexOf(id)===i).slice(0,4);
  const stampRows=Math.min(4,stamps.length,stack.length+1);
  function stackFields(ids:number[]){
    return {stamp:ids[0],overlays:ids.length>1?ids.slice(1,4):undefined};
  }
  function setStamp(row:number,id?:number){
    const next=stack.slice();
    if(id===undefined)next.splice(row,1);
    else if(stamps.includes(id)&&!stack.includes(id)&&row<4)next[row]=id;
    else return;
    save({...graph,...stackFields(next)});
    pick(null);
  }
  const height=(i:number,list=nodes)=>{
    if(i===3)return 250+30*Math.max(0,Math.min(4,list.filter(n=>n.kind==='stamp').length)-1);
    return [80,210,240][i]??(list[i-4]?.kind==='stamp'?380:175);
  };
  // Keep saved layouts usable when a stamp gains extra rows.
  function separate(points:Point[],list=nodes){
    if(!list.some(n=>n.kind==='stamp'))return points;
    const placed:Point[]=[];
    points.forEach(({x,y},i)=>{
      for(;;){
        const hit=placed.findIndex((p,j)=>x<p.x+(widths[j]??230)+32&&x+(widths[i]??230)+32>p.x&&
          y<p.y+height(j,list)+16&&y+height(i,list)+16>p.y);
        if(hit<0)break;
        y=placed[hit].y+height(hit,list)+16;
      }
      placed.push({x,y});
    });
    return placed;
  }
  const layoutKey='graphPositions.'+id;
  const dry=dryPreset(preset);
  const factory=useState(()=>dry?dryGraph(dry):undefined)[0];
  const layout=(count:number)=>factory&&count===factory.graph.nodes.length?factory.positions:preset==='node_sumi'&&count===20?sumiPositions:Array.from({length:count+4},(_,i)=>initial[i]??{
    x:20+((i-5)%3)*272,y:540+Math.floor((i-5)/3)*200
  });
  const [pos,setPos]=useState(()=>{
    const saved=preference(layoutKey,load());
    return separate(Array.isArray(saved)&&saved.length===nodes.length+4&&saved.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y))?saved:layout(nodes.length));
  });
  const [tip,setTip]=useState<Point|null>(null);
  const cable=useRef<{x:number;y:number;id:number;previous:number|null}>();
  const movedCable=useRef(false);
  const width=(i:number)=>widths[i]??230;
  const scroll=useRef<HTMLDivElement>(null);
  const [view,setView]=useState({x:0,y:0,z:1});
  const [menu,showMenu]=useState<Point|null>(null);
  const pan=useRef<{id:number;x:number;y:number}>();
  function endPan(box:HTMLDivElement,id:number){
    if(pan.current?.id!==id)return;
    pan.current=undefined;
    delete box.dataset.panning;
    if(box.hasPointerCapture(id))box.releasePointerCapture(id);
  }
  const pointer=useRef<Point>();
  const local=(x:number,y:number)=>({x:(x-view.x)/view.z,y:(y-view.y)/view.z});
  function frame(){
    const box=scroll.current!;
    const left=Math.min(...pos.map(p=>p.x)),top=Math.min(...pos.map(p=>p.y));
    const w=Math.max(...pos.map((p,i)=>p.x+width(i)))-left;
    const h=Math.max(...pos.map((p,i)=>p.y+height(i)))-top;
    const z=Math.max(.05,Math.min(1,(box.clientWidth-44)/w,(box.clientHeight-44)/h));
    setView({x:(box.clientWidth-w*z)/2-left*z,y:(box.clientHeight-h*z)/2-top*z,z});
  }
  useLayoutEffect(()=>{
    const box=scroll.current!;
    function wheel(e:WheelEvent){
      if((e.target as HTMLElement).closest('.node-picker'))return;
      e.preventDefault();
      if(pan.current||drag.current||cable.current)return;
      const r=box.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
      setView(v=>{
        const z=Math.max(.05,Math.min(3,v.z*Math.exp(-Math.sign(e.deltaY)*.14)));
        return {z,x:x-(x-v.x)*z/v.z,y:y-(y-v.y)*z/v.z};
      });
    }
    const releaseSpace=(e:KeyboardEvent)=>{
      if(e.code==='Space')delete box.dataset.hand;
    };
    const reset=()=>{
      delete box.dataset.hand;
      if(pan.current)endPan(box,pan.current.id);
    };
    box.addEventListener('wheel',wheel,{passive:false});
    window.addEventListener('keyup',releaseSpace,true);
    window.addEventListener('blur',reset);
    return ()=>{
      box.removeEventListener('wheel',wheel);
      window.removeEventListener('keyup',releaseSpace,true);
      window.removeEventListener('blur',reset);
    };
  },[]);
  function position(next:Point[]){
    setPos(next);
    remember(layoutKey,next);
  }
  const drag=useRef<{id:number;start:Point;points:Point[]}>();
  const {linked,toggleLink}=usePressureCurve(preset,erase,true);
  const size=useHarmonyStore(s=>erase?s.eraserSize:s.brushSize);
  const opacity=useHarmonyStore(s=>erase?s.eraserOpacity:s.brushOpacity);
  const min=useHarmonyStore(s=>erase?s.eraserMinSize:s.brushMinSize);
  const tool=useHarmonyStore(s=>s.activeTool);
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    scroll.current?.focus({preventScroll:true});
    if(preset==='node_sumi'||nodes.length>1||nodes[0]?.kind==='stamp')frame();
    return ()=>node.close();
  },[]);
  const [source,pick]=useState<number|null>(null);
  const names=['Pressão','Tamanho','Opacidade',...nodes.map((n,k)=>
    n.name??({curve:'Curva',mix:'Mistura',math:'Matemática',noise:'Ruído',random:'Aleatório',time:'Tempo',stamp:'Carimbo'}[n.kind])+(k?' '+(k+1):''))];
  const index=(n:number)=>n>=3?n+1:n;
  const links=[[0,1],[linked?1:0,2],[index(outputs[0]),3],[index(outputs[1]),3]];
  if(graph.shape!==undefined&&!erase)links.push([index(graph.shape),3,118]);
  const stampY=graph.shape!==undefined&&!erase?148:118;
  stack.forEach((id,row)=>links.push([index(id),3,stampY+30*row]));
  nodes.forEach((node,k)=>{
    if(node.kind==='stamp')stampChannels.forEach((slot,i)=>{
      const id=node.modulation?.[slot];
      if(id!==undefined&&numeric(id))links.push([index(id),k+4,slotY(i)]);
    });
    if(node.kind==='stamp'&&node.weightInput!==undefined&&numeric(node.weightInput))
      links.push([index(node.weightInput),k+4,slotY(stampChannels.length)]);
    if(node.kind==='mix'||node.kind==='math')links.push([index(node.inputs[0]),k+4,58],[index(node.inputs[1]),k+4,88]);
  });
  function add(kind:BrushNode['kind']){
    const node:BrushNode=kind==='time'
      ? {kind,inputs:[0,0],curve:[.7,.92],wave:'sine',frequency:2,percent:50}
      : {kind,inputs:[source!==null&&numeric(source)?source:1,2],curve:[.7,.92],percent:50,scale:kind==='random'?6:24,seed:nodes.length+1};
    const append=kind==='stamp'&&stack.length<4;
    save({...graph,...(append?stackFields([...stack,nodes.length+3]):{}),nodes:[...nodes,node]});
    if(!menu)return;
    const box=scroll.current!;
    const x=Math.max(12,Math.min(menu.x,box.clientWidth-242*view.z));
    const list=[...nodes,node];
    const y=Math.max(12,Math.min(menu.y,box.clientHeight-(height(pos.length,list)+10)*view.z));
    const next=separate([...pos,local(x,y)],list);
    position(next);
    const bottom=next[pos.length].y+height(pos.length,list);
    if(bottom*view.z+view.y>box.clientHeight)setView({...view,y:box.clientHeight-12-bottom*view.z});
    pick(null);
    showMenu(null);
    box.focus();
  }
  function change(k:number,patch:Partial<BrushNode>){
    if('modulation' in patch||'weightInput' in patch)pick(null);
    save({...graph,nodes:nodes.map((node,j)=>j===k?{...node,...patch}:node)});
  }
  function drop(k:number){
    if((graph.shape===k+3||outputs.includes(k+3)||nodes.some(n=>(n.kind==='mix'||n.kind==='math')&&n.inputs.includes(k+3)))&&
      !window.confirm('Excluir este nó? As entradas afetadas voltarão às curvas de tamanho e opacidade.'))return;
    save(removeNode(graph,k+3));
    position(pos.filter((_,j)=>j!==k+4));
    pick(null);
  }
  function port(k:number,channel:0|1){
    const output=k<0;
    const pair=k===-2?[graph.shape??0,0] as [number,number]:output?outputs:nodes[k].inputs;
    const allowed=(n:number)=>numeric(n)&&(output||!depends(nodes,n,k+3));
    const label=k===-2?'Distorção':output?names[channel+1]:channel?'B':'A';
    function connect(n:number){
      if(!allowed(n))return;
      const next:[number,number]=[...pair];
      next[channel]=n;
      if(k===-2)save({...graph,shape:n});
      else if(output)save({...graph,outputs:next});
      else change(k,{inputs:next});
      pick(null);
    }
    return <div className="route" key={channel}>
      <button className="jack" data-channel={k===-2?2:channel} disabled={source===null||!allowed(source)}
        title={'Enviar para '+label} onClick={()=>source!==null&&connect(source)}/>
      {label}
      <select aria-label={'Entrada de '+label} value={pair[channel]} onChange={e=>connect(Number(e.target.value))}>
        {names.map((n,j)=><option key={j} disabled={!allowed(j)} value={j}>{j===0?'Pressão direta':n}</option>)}
      </select>
    </div>;
  }
  return createPortal(<dialog ref={dialog} className="brush-nodes" aria-label="Nós do pincel"
    onKeyDown={e=>{
      e.stopPropagation();
      if(e.defaultPrevented||menu)return;
      if(e.key==='Home'&&(e.target as HTMLElement).closest('input,select,textarea,[contenteditable]'))return;
      if(e.code==='Space'&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
        const target=e.target as HTMLElement;
        if(target.closest('input:not([type=range]),select,textarea,[contenteditable]'))return;
        // Preserve native Space activation on buttons unless a drag moves focus.
        if(!target.closest('button'))e.preventDefault();
        if(!e.repeat&&!pan.current&&!drag.current&&!cable.current)scroll.current!.dataset.hand='true';
        return;
      }
      if(e.key==='Escape'&&source!==null){e.preventDefault();pick(null)}
      if(e.key==='Home'){e.preventDefault();frame()}
      if(e.shiftKey&&e.code==='KeyA'){
        e.preventDefault();
        showMenu(pointer.current??{x:scroll.current!.clientWidth/2,y:scroll.current!.clientHeight/2});
      }
    }} onCancel={e=>{e.preventDefault();close()}}>
    <header><Workflow size={18}/><strong>{erase?'Borracha':brushLabel(preset)}</strong>
      <button title="Enquadrar todos (Home)" onClick={frame}>{Math.round(view.z*100)}%</button>
      {source!==null?<button onClick={()=>pick(null)}>{names[source]} → escolha uma entrada · Cancelar</button>:<span>Adicionar · Shift+A　Mover · Espaço + arraste</span>}
      <button title="Restaurar posições" onClick={()=>{position(separate(layout(nodes.length)));setView({x:0,y:0,z:1})}}><RotateCcw size={15}/></button>
      <button title="Voltar ao editor comum" onClick={close}><X size={17}/></button>
    </header>
    <div ref={scroll} className="node-scroll" tabIndex={-1}
      style={{backgroundPosition:view.x+'px '+view.y+'px',backgroundSize:Math.max(7,17*view.z)+'px '+Math.max(7,17*view.z)+'px'}}
      onContextMenu={e=>{
        e.preventDefault();e.stopPropagation();
        if((e.target as HTMLElement).closest('section,.node-picker'))return;
        const r=e.currentTarget.getBoundingClientRect();
        showMenu({x:e.clientX-r.left,y:e.clientY-r.top});
      }}
      onPointerDownCapture={e=>{
        if(menu||pan.current||drag.current||cable.current)return;
        const box=e.currentTarget;
        const blank=!(e.target as Element).closest('section,.node-picker');
        const primary=e.button===0&&e.isPrimary;
        if(e.button!==1&&!(primary&&(box.dataset.hand||(blank&&e.pointerType==='pen'))))return;
        e.preventDefault();e.stopPropagation();
        box.focus({preventScroll:true});
        box.setPointerCapture(e.pointerId);
        pan.current={id:e.pointerId,x:e.clientX-view.x,y:e.clientY-view.y};
        box.dataset.panning='true';
      }}
      onPointerMove={e=>{
        const r=e.currentTarget.getBoundingClientRect();
        pointer.current={x:e.clientX-r.left,y:e.clientY-r.top};
        const p=pan.current;
        if(p?.id===e.pointerId)setView({...view,x:e.clientX-p.x,y:e.clientY-p.y});
      }}
      onPointerUp={e=>endPan(e.currentTarget,e.pointerId)}
      onPointerCancel={e=>endPan(e.currentTarget,e.pointerId)}
      onLostPointerCapture={e=>endPan(e.currentTarget,e.pointerId)}>
      <div className="node-board" style={{transform:'translate('+view.x+'px,'+view.y+'px) scale('+view.z+')'}}>
      <svg width="830" height="540" style={{overflow:"visible"}} aria-hidden>{links.map(([a,b,y],i)=>
        <path key={i} d={wire({x:pos[a].x+width(a),y:pos[a].y+19},
          {x:pos[b].x,y:pos[b].y+(y??(i>=2?(i%2?88:58):19))})} fill="none" stroke={i%2?'#a289fa':'var(--accent-blue)'} strokeWidth={2}/>
      )}
      {tip&&source!==null&&<path d={wire({x:pos[index(source)].x+width(index(source)),y:pos[index(source)].y+19},tip)}
        stroke="var(--accent-blue)" fill="none" strokeWidth={2} strokeDasharray="5 4"/>}
      </svg>
      {[...names.slice(0,3),'Resultado',...names.slice(3)].map((title,i)=>
        <section key={title} data-node={i} style={{left:pos[i].x,top:pos[i].y,width:width(i)}}>
          <header onPointerDown={e=>{
            if(e.button!==0||drag.current)return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current={id:e.pointerId,start:{x:e.clientX,y:e.clientY},points:pos};
          }} onPointerMove={e=>{
            const d=drag.current;
            if(!d||d.id!==e.pointerId)return;
            setPos(d.points.map((p,j)=>i!==j?p:{
              x:p.x+(e.clientX-d.start.x)/view.z,
              y:p.y+(e.clientY-d.start.y)/view.z}));
          }} onPointerUp={e=>{
            if(drag.current?.id===e.pointerId){position(separate(pos));drag.current=undefined}
          }} onLostPointerCapture={()=>{if(drag.current)setPos(drag.current.points);drag.current=undefined}}>
            <GripVertical size={14}/><span className="node-title" title={title}>{title}</span>
          </header>
          {i!==3&&<button className="jack out" data-source={(i>3?i-1:i)} aria-pressed={source===(i>3?i-1:i)}
            title={'Conectar '+title}
            onPointerDown={e=>{
              if(e.button!==0)return;
              movedCable.current=false;
              cable.current={id:e.pointerId,x:e.clientX,y:e.clientY,previous:source};
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={e=>{
              const start=cable.current;
              if(!start||start.id!==e.pointerId)return;
              if(!movedCable.current&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<4)return;
              movedCable.current=true;
              pick(i>3?i-1:i);
              const box=scroll.current!;
              const rect=box.getBoundingClientRect();
              setTip(local(e.clientX-rect.left,e.clientY-rect.top));
            }}
            onPointerUp={e=>{
              if(cable.current?.id!==e.pointerId)return;
              if(movedCable.current){
                document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLButtonElement>('button.jack[data-channel]:enabled')?.click();
                pick(null);setTip(null);
              }
              cable.current=undefined;
            }}
            onLostPointerCapture={()=>{
              if(cable.current){pick(cable.current.previous);cable.current=undefined;setTip(null)}
            }}
            onClick={e=>{
              if(!e.detail||!movedCable.current)pick(source===(i>3?i-1:i)?null:(i>3?i-1:i));
              movedCable.current=false;
            }}/>}
          {i===0&&<div className="node-ramp">0 <span/> 100%</div>}
          {i===1&&<CurveEditor preset={preset} erase={erase} alpha={false}/>}
          {i===2&&<>
            <CurveEditor preset={preset} erase={erase} alpha/>
            {!linked&&<button className="node-link" onClick={toggleLink}><Link2 size={14}/>Usar curva de tamanho</button>}
          </>}
          {i>=4&&<button className="remove-node" title={'Excluir '+title} onClick={()=>drop(i-4)}><Trash2 size={13}/></button>}
          {i>=4&&(nodes[i-4].kind==='stamp'?<StampControls node={nodes[i-4]} names={names} source={source} multiple={stamps.length>1}
            allowed={numeric} update={patch=>change(i-4,patch)}/>:nodes[i-4].kind==='mix'?<>
            {port(i-4,0)}{port(i-4,1)}
            <NodeParameter mix label="Peso de B" value={nodes[i-4].percent} update={percent=>change(i-4,{percent})}/>
            <div className="mix-note">Opacidade original usa pressão linear.</div>
          </>:nodes[i-4].kind==='math'?<>
            {port(i-4,0)}{port(i-4,1)}
            <label className="route">Operação
              <select value={nodes[i-4].op??'multiply'} onChange={e=>change(i-4,{op:e.target.value as Operation})}>
                {Object.entries(operations).map(([op,title])=><option key={op} value={op}>{title}</option>)}
              </select>
            </label>
            <div className="mix-note">Saída limitada entre 0 e 100%</div>
          </>:nodes[i-4].kind==='time'?<>
            <label className="route">Forma de onda
              <select value={nodes[i-4].wave??'sine'}
                onChange={e=>change(i-4,{wave:e.target.value as BrushNode['wave']})}>
                <option value="sine">Senoidal</option>
                <option value="triangle">Triangular</option>
                <option value="ramp">Rampa</option>
                <option value="pulse">Pulso</option>
              </select>
            </label>
            <NodeParameter label="Frequência" min={0.1} max={12} step={0.1} unit="Hz"
              value={nodes[i-4].frequency??2} update={frequency=>change(i-4,{frequency})}/>
            <NodeParameter label="Intensidade" value={nodes[i-4].percent??50} update={percent=>change(i-4,{percent})}/>
          </>:nodes[i-4].kind!=='curve'?<>
            <NodeParameter label="Variação" value={nodes[i-4].percent} update={percent=>change(i-4,{percent})}/>
            <NodeParameter label="Escala" min={1} max={128} unit="px"
              value={nodes[i-4].scale??24} update={scale=>change(i-4,{scale})}/>
            <button className="node-link" onClick={()=>change(i-4,{seed:(nodes[i-4].seed??1)+1})}>Variar padrão · {nodes[i-4].seed??1}</button>
          </>:<>
            {nodes[i-4].curve.map((v,j)=><NodeParameter key={j} label={j?'Fim':'Início'}
              value={Math.round(v*100)} update={percent=>{
                const curve:[number,number]=[...nodes[i-4].curve];
                curve[j]=percent/100;
                change(i-4,{curve});
              }}/>)}
            <div className="mix-note">Resposta à pressão da caneta</div>
          </>)}
          {i===3&&<>
            {port(-1,0)}{port(-1,1)}
            {graph.shape!==undefined&&!erase&&port(-2,0)}
            {Array.from({length:stampRows},(_,row)=>{
              const selected=stack[row];
              const suffix=row?' '+(row+1):'';
              return <div className="route stamp-output" key={row}>
                <button className="jack" style={{top:stampY+30*row-10}} data-channel="stamp" data-slot={row}
                  disabled={source===null||!stamps.includes(source)||stack.includes(source)}
                  title={'Conectar carimbo'+suffix} onClick={()=>source!==null&&setStamp(row,source)}/>
                Ponta{suffix}
                <select aria-label={'Ponta animada'+suffix} value={selected??''}
                  onChange={e=>setStamp(row,e.target.value===''?undefined:Number(e.target.value))}>
                  <option value="">{row===0&&stack.length<=1?'Original':selected?'Remover':'Adicionar…'}</option>
                  {stamps.map(id=><option key={id} value={id} disabled={id!==selected&&stack.includes(id)}>{names[id]}</option>)}
                </select>
                <button className="output-unlink" title={'Desconectar ponta '+(row+1)} disabled={selected===undefined}
                  onClick={()=>setStamp(row)}><X size={13}/></button>
              </div>;
            })}
            <BrushStrokeThumbnail preset={preset} tool={erase?'eraser':tool==='pencil'?'pencil':'brush'}
              size={Math.min(28,size)} opacity={opacity} minRatio={min/100} color="#202128"/>
            <small>{size} px · {Math.round(opacity*100)}%{size>28?' · reduzido':''}</small>
          </>}
        </section>)}
    </div>
      {menu&&<AddBrushNode add={add} close={()=>{showMenu(null);scroll.current?.focus()}}
        x={Math.max(4,Math.min(menu.x,scroll.current!.clientWidth-252))}
        y={Math.max(4,Math.min(menu.y,scroll.current!.clientHeight-424))}/>}
    </div>
  </dialog>,document.body);
}
