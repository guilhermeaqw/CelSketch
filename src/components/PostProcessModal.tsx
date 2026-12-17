import { useRef } from 'react';
import { addPostLayer, editPostLayer, type PostGesture } from '../store/postLayers';
import { PostOpacity } from './PostOpacity';
import { ChevronDown, Film, MoveRight, RotateCcw, Sun } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import type { PostProcessSettings } from '../types/harmony';
import { DEFAULT_POST_PROCESS, POST_PROCESS_PRESETS } from '../utils/postProcessUtils';
import { PostPresets } from './PostPresets';
import { ComparePost } from './ComparePost';
import './PostProcessModal.css';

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
  const gesture = useRef<PostGesture | undefined>(undefined);
  const layer = useHarmonyStore(s => layerId ? s.layers.find(l => l.id === layerId)
    : s.layers.find(l => l.id === s.activeLayerId && l.postProcess)
      ?? (s.postProcess.enabled ? undefined : s.layers.find(l => l.postProcess)));
  const global = useHarmonyStore(s => s.postProcess);
  const settings = layer?.postProcess ?? global;
  const update = (patch: Partial<PostProcessSettings>) => {
    if (!layer) {
      if (!layerId) addPostLayer(patch, false, gesture.current);
      return;
    }
    editPostLayer(layer.id, target => ({
      ...target, postProcess: {...DEFAULT_POST_PROCESS, ...target.postProcess, ...patch}
    }), gesture.current);
  };
  const reset = () => update(DEFAULT_POST_PROCESS);
  return (
    <section className="cs-post" aria-label="Pós-produção"
      onPointerDownCapture={e => {
        if (e.target instanceof HTMLInputElement && e.target.type === 'range') gesture.current = {};
      }}
      onLostPointerCapture={() => {gesture.current = undefined;}}
      onPointerUpCapture={() => {gesture.current = undefined;}}>
      {layer ? <>
        {!layerId && <div className="post-layer-title">{layer.name}</div>}
        <PostOpacity layer={layer}/>
      </> : <button type="button" className="post-create" onClick={() => addPostLayer()}>
        {global.enabled ? 'Converter em camada' : '+ Criar camada de pós-produção'}
      </button>}
      <fieldset disabled={layer?.locked} style={{border:0,margin:0,padding:0,minWidth:0}}>
      <div className="cs-post-actions">
        <label>
          <input type="checkbox" role="switch" checked={settings.enabled}
            onChange={e => update({ enabled: e.currentTarget.checked })} />
          Aplicar efeitos
        </label>
        <button type="button" onClick={reset} title="Restaurar todos os efeitos de fábrica">
          <RotateCcw size={13} aria-hidden />Redefinir
        </button>
      </div>
      <ComparePost />
      <div className="cs-post-factory" role="group" aria-label="Estilos de fábrica">
        <h3>Estilos de fábrica</h3>
        <div>
          {POST_PROCESS_PRESETS.map(preset => {
            const [label, description] = factoryLabels[preset.id] ?? [preset.label, preset.desc];
            const selected = settings.enabled && groups.every(group =>
              group.controls.every(([key]) => settings[key] === preset.settings[key]));
            return (
              <button key={preset.id} type="button" title={description} aria-pressed={selected}
                onClick={() => update(preset.settings)}>
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <PostPresets postProcess={settings} setPostProcess={update} />
      {groups.map(({ title, icon: Icon, controls }) => (
        <details key={title} className="cs-post-group" open>
          <summary>
            <Icon size={14} aria-hidden />{title}<ChevronDown size={14} aria-hidden />
          </summary>
          {controls.map(([key, label, min, max, step, unit]) => {
            const value = settings[key] ?? DEFAULT_POST_PROCESS[key];
            const text = value.toFixed(step === 1 ? 0 : 1).replace('.', ',') + unit;
            const restore = () => update({ [key]: DEFAULT_POST_PROCESS[key] });
            return (
              <div key={key} className="cs-post-control">
                <label>
                  <span>{label}</span>
                  <input type="range" min={min} max={max} step={step} value={value}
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
      </fieldset>
    </section>
  );
}
