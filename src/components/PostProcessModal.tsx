import { useId, useRef, useState } from 'react';
import { addPostLayer, editPostLayer, type PostGesture } from '../store/postLayers';
import { PostOpacity } from './PostOpacity';
import { ChevronDown, EyeOff, Film, MoveRight, RotateCcw, Sun } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import type { PostProcessSettings } from '../types/harmony';
import { DEFAULT_POST_PROCESS, POST_PROCESS_PRESETS } from '../utils/postProcessUtils';
import { GLITCH_PATTERNS } from '../utils/postPresets';
import { ScanLine } from 'lucide-react';
import { PostPresets } from './PostPresets';
import { ComparePost } from './ComparePost';
import './PostProcessModal.css';
import './PostThemes.css';

type Parameter = Exclude<keyof PostProcessSettings, 'enabled'>;
type Control = [Parameter, string, number, number, number, string];

const groups: { title: string; icon: typeof Sun; controls: Control[] }[] = [
  {
    title: 'Luz e brilho', icon: Sun,
    controls: [
      ['bloomIntensity', 'Brilho difuso', 0, 100, 1, '%'],
      ['bloomRadius', 'Raio do brilho', 4, 40, 1, ' px'],
      ['bloomThreshold', 'Limiar de luz', 90, 245, 1, '']
    ]
  },
  {
    title: 'Lente e textura', icon: Film,
    controls: [
      ['chromaticAberration', 'Aberração cromática', 0, 18, 0.5, ' px'],
      ['vignette', 'Vinheta', 0, 100, 1, '%'],
      ['filmGrain', 'Grão de filme', 0, 40, 1, '%']
    ]
  },
  {
    title:'Glitch', icon:ScanLine, controls:[
      ['glitchShift','Deslocamento',0,160,1,' px'],
      ['glitchSize','Tamanho',8,120,1,' px'],
      ['glitchSeed','Variação',1,100,1,'']
    ]
  },
  {
    title:'Desfoque focal', icon:Sun, controls:[
      ['focusBlur','Desfoque',0,32,1,' px'],['focusRadius','Área nítida',0,70,1,'%'],
      ['focusX','Centro X',0,100,1,'%'],['focusY','Centro Y',0,100,1,'%']
    ]
  },
  {
    title: 'Movimento', icon: MoveRight,
    controls: [
      ['motionBlur', 'Desfoque de movimento', 0, 24, 1, ' px'],
      ['motionBlurAngle', 'Ângulo', 0, 360, 1, '°']
    ]
  }
];

const factoryLabels: Record<string, [string, string]> = {
  anime_bloom: ['Brilho de anime', 'Luzes difusas e vinheta leve'],
  impact_rgb: ['Impacto cromático', 'Separação intensa de cores e brilho forte'],
  speed_action: ['Ação e velocidade', 'Desfoque horizontal e leve separação de cores'],
  cinema_90s: ['Anime dos anos 90', 'Brilho suave, grão de filme e vinheta']
};

export function PostProcessModal({layerId}: {layerId?: string} = {}) {
  const accordion = useId();
  const [styles, showStyles] = useState(false);
  const gesture = useRef<PostGesture | undefined>(undefined);
  const layer = useHarmonyStore(s => layerId ? s.layers.find(l => l.id === layerId)
    : s.layers.find(l => l.id === s.activeLayerId && l.postProcess)
      ?? (s.postProcess.enabled ? undefined : s.layers.find(l => l.postProcess)));
  const global = useHarmonyStore(s => s.postProcess);
  const settings = {...DEFAULT_POST_PROCESS,...(layer?.postProcess ?? global)};
  const [initialGroup] = useState(() => settings.glitchShift ? groups[2] : groups.find(group =>
    group.controls.some(([key]) => settings[key] !== DEFAULT_POST_PROCESS[key])) ?? groups[0]);
  const update = (patch: Partial<PostProcessSettings>) => {
    if (!layer) {
      if (!layerId) addPostLayer(patch, false, gesture.current);
      return;
    }
    editPostLayer(layer.id, target => ({
      ...target, postProcess: {...DEFAULT_POST_PROCESS, ...target.postProcess, ...patch}
    }), gesture.current);
  };
  function position(e:React.PointerEvent<HTMLDivElement>){
    const r=e.currentTarget.getBoundingClientRect();
    const percent=(v:number)=>Math.max(0,Math.min(100,Math.round(100*v)));
    update({focusX:percent((e.clientX-r.left)/r.width),focusY:percent((e.clientY-r.top)/r.height)});
  }
  const reset = () => update(DEFAULT_POST_PROCESS);
  return (
    <section className="cs-post" aria-label="Pós-produção"
      onPointerDownCapture={e => {
        if (e.target instanceof HTMLInputElement && e.target.type === 'range') gesture.current = {};
      }}
      onLostPointerCapture={() => {gesture.current = undefined;}}
      onPointerUpCapture={() => {gesture.current = undefined;}}>
      <div className="post-head">
      {layer ? <>
        {!layerId && <div className="post-layer-title">{layer.name}
          <button type="button" className="post-create" onClick={()=>addPostLayer()}>+ Nova camada</button></div>}
        <PostOpacity layer={layer}/>
      </> : <button type="button" className="post-create" onClick={() => addPostLayer()}>
        {global.enabled ? 'Converter em camada' : '+ Criar camada de pós-produção'}
      </button>}
      <fieldset disabled={layer?.locked}>
      <div className="cs-post-actions">
        <label>
          <input type="checkbox" role="switch" checked={settings.enabled}
            onChange={e => update({ enabled: e.currentTarget.checked })} />
          Aplicar efeitos
        </label>
        <button type="button" onClick={reset} title="Restaurar todos os efeitos de fábrica">
          <RotateCcw size={14} aria-hidden />Redefinir
        </button>
      </div>
      </fieldset>
      <div className="post-pages" role="group" aria-label="Controles de pós-produção">
        <button type="button" aria-pressed={!styles} onClick={()=>showStyles(false)}>Ajustes</button>
        <button type="button" aria-pressed={styles} onClick={()=>showStyles(true)}>Estilos</button>
      </div>
      </div>
      <fieldset className="post-body" disabled={layer?.locked}>
      <div hidden={!styles}>
      <div className="cs-post-factory" role="group" aria-label="Estilos de fábrica">
        <h3>Estilos de fábrica</h3>
        <div>
          {POST_PROCESS_PRESETS.map(preset => {
            const [label, description] = factoryLabels[preset.id] ?? [preset.label, preset.desc];
            const selected = settings.enabled && settings.glitchPattern === (preset.settings.glitchPattern ?? 1) && groups.every(group =>
              group.controls.every(([key]) => settings[key] === (preset.settings[key]??DEFAULT_POST_PROCESS[key])));
            return (
              <button key={preset.id} type="button" title={description} aria-pressed={selected}
                onClick={() => update({...DEFAULT_POST_PROCESS,...preset.settings})}>
                <span>{label}</span><small>{description}</small>
              </button>
            );
          })}
        </div>
      </div>
      <PostPresets postProcess={settings} setPostProcess={update} />
      </div>
      <div hidden={styles}>
      {groups.map(({ title, icon: Icon, controls }) => (
        <details key={title} className="cs-post-group" {...{name:accordion}} open={title===initialGroup.title}>
          <summary>
            <Icon size={14} aria-hidden />{title}
            {settings.enabled && controls.some(([key])=>settings[key] !== DEFAULT_POST_PROCESS[key]) &&
              <span className="post-changed" title="Ajustes personalizados" aria-label="Ajustes personalizados"/>}
            <ChevronDown size={14} aria-hidden />
          </summary>
          {title==='Desfoque focal' && <div aria-label="Arraste o centro do foco" style={{height:100,margin:12,touchAction:'none',
            background:'radial-gradient(circle at '+settings.focusX+'% '+settings.focusY+'%,white 3px,transparent 4px 9px,#aaa 10px,transparent 11px),var(--bg-input)',cursor:'crosshair'}}
            onPointerDown={e=>{gesture.current={};e.currentTarget.setPointerCapture(e.pointerId);position(e)}}
            onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))position(e)}}/>}
          {title==='Glitch' && <label className="post-pattern">Padrão
            <select value={settings.glitchPattern} onChange={e=>update({enabled:true,
              glitchPattern:Number(e.currentTarget.value), glitchShift:settings.glitchShift || 24})}>
              {GLITCH_PATTERNS.map((label,i)=><option key={label} value={i+1}>{label}</option>)}
            </select>
          </label>}
          {controls.map(([key, label, min, max, step, unit]) => {
            const value = settings[key] ?? DEFAULT_POST_PROCESS[key] ?? 0;
            const text = value.toFixed(step === 1 ? 0 : 1).replace('.', ',') + unit;
            const restore = () => update({ [key]: DEFAULT_POST_PROCESS[key] });
            return (
              <div key={key} className="cs-post-control">
                <label>
                  <span>{label}</span>
                  <input type="range" style={{'--amount': `${100*(value-min)/(max-min)}%`} as React.CSSProperties} min={min} max={max} step={step} value={value}
                    aria-valuetext={text} title="Clique duas vezes para restaurar o valor padrão"
                    onChange={e => update({ enabled: true, [key]: e.currentTarget.valueAsNumber })}
                    onDoubleClick={restore} />
                </label>
                <button type="button" onClick={restore} title="Restaurar o valor padrão"
                  aria-label={`Restaurar ${label.toLowerCase()} para ${DEFAULT_POST_PROCESS[key]}${unit}`}>
                  {text}
                </button>
              </div>
            );
          })}
        </details>
      ))}
      </div>
      </fieldset>
      {layer && !layer.visible ?
        <button type="button" className="compare-post" onClick={()=>useHarmonyStore.getState().toggleLayerVisibility(layer.id)}>
          <EyeOff size={15}/>Mostrar camada oculta
        </button> : <ComparePost />}
    </section>
  );
}
