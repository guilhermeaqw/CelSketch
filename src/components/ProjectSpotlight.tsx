import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, ChevronsDown, ChevronsUp, FileImage } from 'lucide-react';
import { formatProjectTitle } from './ProjectGrid';
import './ProjectSpotlight.css';

type Props = {
  design:'prisma'|'eclipse';
  paths: string[];
  covers: Record<string,string>;
  ensureCover: (path:string, visible:()=>boolean)=>void;
  open: (path:string)=>void;
  busy?: boolean;
};

export function ProjectSpotlight({design,paths,covers,ensureCover,open,busy}:Props) {
  const [selected,select]=useState('');
  const [collapsed,collapse]=useState(()=>sessionStorage.getItem('prisma.compact')==='yes');
  const index=Math.max(0,paths.indexOf(selected));
  const path=paths[index];
  const title=formatProjectTitle(path);
  const shift=(step:number)=>select(paths[(index+step+paths.length)%paths.length]);
  useEffect(()=>{
    if(collapsed)return;
    let visible=true;
    ensureCover(path,()=>visible);
    return ()=>{visible=false};
  },[path,collapsed,ensureCover]);

  return <section className="spotlight" aria-label="Projetos recentes" data-compact={collapsed}>
    <button className="spot-fold" aria-expanded={!collapsed}
      title={collapsed?'Mostrar projetos recentes':'Recolher projetos recentes'}
      onClick={()=>{
        sessionStorage.setItem('prisma.compact',collapsed?'no':'yes');
        collapse(!collapsed);
      }}>
      {collapsed?<><ChevronsDown size={15}/>Recentes</>:<><ChevronsUp size={16}/>Ver biblioteca</>}
    </button>
    {!collapsed && <>
      {covers[path] && <img className="spot-echo" src={covers[path]} alt="" draggable={false}/>}
      {design==='eclipse' && <div aria-hidden="true" className="spot-word">CelSketch</div>}
      <div className="spot-info" key={path+design}>
        <div className="spot-kicker">Projetos recentes</div>
        <h2 aria-live="polite" title={title}>{title}</h2>
        <button className="spot-open" disabled={busy} onClick={()=>open(path)}>
          Continuar <ArrowUpRight size={18}/>
        </button>
      </div>
      <div className="spot-art" key={design+path} aria-hidden="true">
        <div className="spot-print" key={path}>
          {covers[path]?<img src={covers[path]} alt="" draggable={false}/>:<FileImage size={56}/>}
        </div>
      </div>
      <div className="spot-index">
        <div className="spot-number" aria-label={`Projeto ${index+1} de ${paths.length}`}>
          {String(index+1).padStart(2,'0')}<small>/ {String(paths.length).padStart(2,'0')}</small>
        </div>
        {paths.length>1 && <div className="spot-paging">
          <button aria-label="Projeto anterior" onClick={()=>shift(-1)}><ChevronLeft size={18}/></button>
          <button aria-label="Próximo projeto" onClick={()=>shift(1)}><ChevronRight size={18}/></button>
        </div>}
      </div>
    </>}
  </section>;
}
