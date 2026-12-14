import { useEffect, useRef, useState } from 'react';
import { Search, Spline, Blend, Calculator, Waves, Shuffle, Clock, Film } from 'lucide-react';
import type { BrushNode } from '../store/pressureCurves';

const choices = [
  {kind:'curve', title:'Curva', group:'Pressão', detail:'Ajustar a resposta da caneta', icon:Spline},
  {kind:'mix', title:'Mistura', group:'Combinação', detail:'Combinar duas entradas', icon:Blend},
  {kind:'math', title:'Matemática', group:'Operações', detail:'Somar, multiplicar, subtrair e comparar', icon:Calculator},
  {kind:'stamp',title:'Carimbo animado',group:'Ponta',detail:'GIF, MP4 ou sequência de imagens',icon:Film},
  {kind:'time', title:'Tempo', group:'Variação', detail:'Oscilar com o tempo em Hz', icon:Clock},
  {kind:'noise', title:'Ruído', group:'Variação', detail:'Transições suaves ao longo do traço', icon:Waves},
  {kind:'random', title:'Aleatoriedade', group:'Variação', detail:'Valores por área, sem suavização', icon:Shuffle}
] as const;
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

export function AddBrushNode({add,close,x,y}:{
  add:(kind:BrushNode['kind'])=>void;close:()=>void;x:number;y:number;
}){
  const [query,search]=useState('');
  const [active,select]=useState(0);
  const ref=useRef<HTMLDivElement>(null);
  const results=choices.filter(c=>normalize([c.title,c.group,c.detail,c.kind].join(' ')).includes(normalize(query.trim())));
  useEffect(()=>{
    function outside(e:PointerEvent){
      if(!ref.current?.contains(e.target as Node))close();
    }
    document.addEventListener('pointerdown',outside,true);
    return ()=>document.removeEventListener('pointerdown',outside,true);
  },[close]);
  return <div ref={ref} className="node-picker" role="dialog" aria-label="Adicionar nó" style={{left:x,top:y}}
    onKeyDown={e=>{
      if(e.key==='Escape'){e.preventDefault();close()}
      if(e.target instanceof HTMLInputElement&&results.length){
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault();
          select((active+(e.key==='ArrowDown'?1:-1)+results.length)%results.length);
        }
        if(e.key.startsWith('Arrow'))requestAnimationFrame(()=>ref.current?.querySelector('[data-active=true]')?.scrollIntoView({block:'nearest'}));
        if(e.key==='Enter'){e.preventDefault();add(results[active].kind)}
      }
    }}>
    <label><Search size={15}/><input autoFocus aria-label="Buscar nó" placeholder="Buscar nó…" value={query}
      onChange={e=>{search(e.target.value);select(0)}}/></label>
    {results.map(({kind,title,detail,group,icon:Icon},i)=><div key={kind}>
      {results[i-1]?.group!==group&&<small>{group}</small>}
      <button data-add-node={kind} data-active={i===active} onMouseEnter={()=>select(i)} onClick={()=>add(kind)}>
        <Icon size={17}/><span>{title}<small>{detail}</small></span>
      </button>
    </div>)}
    {!results.length&&<small>Nenhum nó encontrado</small>}
  </div>;
}
