import { useLayoutEffect, useRef, useState } from 'react';
import { usePressureCurve } from '../store/pressureCurves';
import { linear, type ResponseCurve } from '../utils/responseCurve';

const presets:Record<string,ResponseCurve>={Linear:linear,Suave:[.7,.92],Firme:[.08,.3],'Em S':[0,1]};
export function PressureCurve({preset,erase=false}:{preset:string;erase?:boolean}){
  const [alpha,setAlpha]=useState(false);
  return <>
    <div className="curve-tabs">
      <button aria-pressed={!alpha} onClick={()=>setAlpha(false)}>Tamanho</button>
      <button aria-pressed={alpha} onClick={()=>setAlpha(true)}>Opacidade</button>
    </div>
    <CurveEditor key={String(alpha)} {...{preset,erase,alpha}}/>
  </>;
}
function CurveEditor({preset,erase,alpha}:{preset:string;erase:boolean;alpha:boolean}){
  const {curve,enabled,reset,update,save}=usePressureCurve(preset,erase,alpha);
  const original=alpha&&!enabled;
  const drag=useRef<{index:number;id:number;start:ResponseCurve}>();
  useLayoutEffect(()=>()=>{if(drag.current)update(drag.current.start)},[preset,erase]);
  const y=(v:number)=>100-90*v;
  function adjust(i:number,v:number){
    const n=Math.max(0,Math.min(1,v));
    update(i===0?[n,curve[1]]:[curve[0],n]);
  }
  return <div style={{marginTop:10,color:'var(--text-muted)',fontSize:11}}>
    <label style={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>Resposta à pressão
      <select aria-label="Curva de pressão" value={original?"original":Object.keys(presets).find(k=>presets[k].every((v,i)=>v===curve[i]))??''}
        onChange={e=>{if(e.target.value==='original')reset();else{update(presets[e.target.value]);save()}}}>
        {alpha&&<option value="original">Original</option>}
        <option value="" disabled>Personalizada</option>
        {Object.keys(presets).map(k=><option key={k}>{k}</option>)}
      </select>
    </label>
    {original?<div style={{marginTop:6}}>Usa a opacidade do preset.</div>:<svg viewBox="0 0 200 110" style={{display:'block',width:'100%',height:110,background:'var(--bg-input)',borderRadius:8,marginTop:6,touchAction:'none',cursor:'ns-resize'}}
      onPointerDown={e=>{
        const p=e.currentTarget.getScreenCTM();
        if(!p||e.button!==0||drag.current)return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const index=e.clientX<p.e+100*p.a?0:1;
        drag.current={index,id:e.pointerId,start:curve};
        adjust(index,(100-(e.clientY-p.f)/p.d)/90);
      }}
      onPointerMove={e=>{
        const p=e.currentTarget.getScreenCTM();
        if(p&&drag.current?.id===e.pointerId)adjust(drag.current.index,(100-(e.clientY-p.f)/p.d)/90);
      }}
      onPointerUp={e=>{if(drag.current?.id===e.pointerId){drag.current=undefined;save()}}}
      onLostPointerCapture={()=>{if(drag.current)update(drag.current.start);drag.current=undefined}}>
      <path d="M10 100H190V10M10 55H190M100 10V100M10 100L190 10" stroke="currentColor" opacity=".22" fill="none"/>
      <path d={'M10 100L70 '+y(curve[0])+' M190 10L130 '+y(curve[1])} stroke="currentColor" strokeDasharray="3 3"/>
      <path d={'M10 100C70 '+y(curve[0])+' 130 '+y(curve[1])+' 190 10'} fill="none" stroke="var(--accent-blue)" strokeWidth="2.5"/>
      {curve.map((v,i)=><circle key={i} cx={70+i*60} cy={y(v)} r={6} fill="var(--accent-blue)" stroke="var(--text-main)"
        role="slider" tabIndex={0} aria-label={i?'Pressão forte':'Pressão leve'} aria-valuenow={Math.round(v*100)}
        onKeyDown={e=>{
          if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
          e.preventDefault();e.stopPropagation();adjust(i,v+(['ArrowUp','ArrowRight'].includes(e.key) ? .02 : -.02));save();
        }}/>)}
    </svg>}
  </div>;
}
