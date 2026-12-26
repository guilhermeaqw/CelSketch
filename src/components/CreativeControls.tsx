import {Shuffle} from 'lucide-react';
import type {PostProcessSettings} from '../types/harmony';
import {ART_STYLES,GLITCH_PATTERNS} from '../utils/postPresets';

type Props = {settings:PostProcessSettings;update:(patch:Partial<PostProcessSettings>)=>void};

function Variation({settings:s,update}:Props){
  return <div className="post-variation">
    <button type="button" title="Redistribuir o padrão sem alterar os outros ajustes"
      onClick={()=>update({enabled:true,glitchSeed:1+((s.glitchSeed??1)+Math.floor(Math.random()*99))%100})}>
      <Shuffle size={13}/>Variar
    </button>
    <label>Animar
      <select aria-label="Intervalo de animação" value={s.glitchInterval??0}
        onChange={e=>update({enabled:true,glitchInterval:Number(e.target.value)})}>
        <option value={0}>Desligado</option>
        {[1,2,3,4,5,6,7,8,9,10,11,12].map(n=><option key={n} value={n}>{n} {n===1?'quadro':'quadros'}</option>)}
      </select>
    </label>
  </div>;
}

export function SignalControls(props:Props){
  const {settings:s,update}=props;
  return <>
    <label className="post-pattern">Padrão
      <select value={s.glitchShift?s.glitchPattern:0} onChange={e=>{
        const glitchPattern=Number(e.target.value);
        update(glitchPattern?{enabled:true,glitchPattern,glitchShift:s.glitchShift||24}:{glitchShift:0});
      }}>
        <option value={0}>Sem deslocamento</option>
        {GLITCH_PATTERNS.map((label,i)=><option key={label} value={i+1}>{label}</option>)}
      </select>
    </label>
    <Variation {...props}/>
  </>;
}

export function CreativeControls(props:Props){
  const {settings:s,update}=props;
  const style=s.creativeStyle??0;
  return <>
    <label className="post-pattern">Estilo
      <select aria-label="Acabamento" value={style} onChange={e=>{
        const id=Number(e.target.value), chosen=ART_STYLES.find(a=>a.settings.creativeStyle===id)?.settings;
        if(!chosen)return update({creativeStyle:0});
        const {creativeSize,creativeColorA,creativeColorB,creativeDensity,creativeDirection}=chosen;
        update({enabled:true,creativeStyle:id,creativeAmount:100,creativeSize,creativeColorA,
          creativeColorB,creativeDensity,creativeDirection});
      }}>
        <option value={0}>Nenhum</option>
        {ART_STYLES.map(a=><option key={a.id} value={a.settings.creativeStyle}>{a.label}</option>)}
      </select>
    </label>
    {[2,4,6,7].includes(style) && <label className="post-pattern">Direção
      <select value={s.creativeDirection} onChange={e=>update({enabled:true,creativeDirection:Number(e.target.value)})}>
        {['Direita','Baixo','Esquerda','Cima'].map((label,i)=><option key={i} value={i}>{label}</option>)}
      </select>
    </label>}
    {[1,5,6,7].includes(style) && <div className="post-colors">Cores
      {(['creativeColorA','creativeColorB'] as const).map((k,i)=><input key={k} type="color"
        aria-label={'Cor '+(i+1)} value={'#'+(s[k]??0).toString(16).padStart(6,'0')}
        onChange={e=>update({enabled:true,[k]:parseInt(e.target.value.slice(1),16)})}/>)}
    </div>}
    {style>0 && style<=7 && <Variation {...props}/>}
  </>;
}
