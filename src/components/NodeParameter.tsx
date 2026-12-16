import { useState } from 'react';

export function NodeParameter({label,value,update,min=0,max=100,step=1,unit='%',mix=false}:{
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
