import { sampleGestures } from '../utils/actionTrace';
import type { HarmonyState } from '../store/types';
import { resolveGraphics } from '../utils/graphicsProfiles';
import type { GraphicsPreference } from '../utils/graphicsPreference';

type PerformanceProps = Pick<HarmonyState,
  'performanceMode' | 'setPerformanceMode' | 'customGraphics' | 'setCustomGraphics'
>;

const modes = [
  ['auto', 'Automático', 'Ajusta a nitidez da tela conforme o computador. Para uso geral.'],
  ['eco', 'Leve', 'Usa menos memória e reduz detalhes na tela. Útil quando o traço fica lento.'],
  ['high', 'Alto', 'Equilibra nitidez e fluidez para desenhar e pintar no dia a dia.'],
  ['ultra', 'Ultra', 'Prioriza detalhes em telas de alta resolução. Pode usar mais memória.'],
  ['custom', 'Personalizado', 'Ajuste cada opção. Suas escolhas ficam salvas ao trocar de modo.']
] as const;
const filterHelp: Record<GraphicsPreference, string> = {
  auto: 'Usa aceleração gráfica quando disponível. Os demais filtros usam o processador.',
  cpu: 'Usa apenas o processador. Útil se os filtros apresentarem falhas gráficas.',
  gpu: 'Prioriza a placa de vídeo nos filtros compatíveis. Se falhar, usa o processador.',
  hybrid: 'Usa o processador nas tarefas leves e tenta a placa de vídeo nas mais pesadas.'
};

export function PerformanceSettings({
  performanceMode,
  setPerformanceMode,
  customGraphics,
  setCustomGraphics
}: PerformanceProps) {
  const options = resolveGraphics(performanceMode, customGraphics);
  const graphics = options.filters;
  const editing = performanceMode === 'custom';

  return (
  <>
    <fieldset aria-describedby="mode-help">
      <legend>Modo de desempenho</legend>
      <div className="cs-modes">
        {modes.map(([id, label]) => (
          <label key={id}>
            <input type="radio" name="performance" checked={performanceMode === id}
              onChange={() => setPerformanceMode(id)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <p id="mode-help" aria-live="polite">{modes.find(([id]) => performanceMode === id)?.[2]}</p>
    </fieldset>
    <fieldset className="cs-graphics" disabled={!editing}>
      <legend>Ajustes gráficos</legend>
      <label className="cs-pref">Escala da tela
        <select value={options.scale} onChange={e=>setCustomGraphics({scale:Number(e.target.value) as 1|1.5|2})}>
          <option value="1">Até 1×</option><option value="1.5">Até 1,5×</option><option value="2">Até 2×</option>
        </select>
      </label>
      {([['layerCache','Mais memória para camadas'],['playbackCache','Reprodução em alta qualidade'],['studyDetail','Prévia 3D detalhada']] as const).map(([key,label]) =>
        <label key={key} className="cs-pref">{label}
          <input type="checkbox" checked={options[key]} onChange={e=>setCustomGraphics({[key]:e.target.checked})}/>
        </label>)}
    <div className="cs-pref settings-filter-graphics">
      <div>
        <label htmlFor="filter-graphics">Processamento dos filtros</label>
        <small id="filter-graphics-help" aria-live="polite">{filterHelp[graphics]}</small>
      </div>
      <select id="filter-graphics" aria-describedby="filter-graphics-help" value={graphics}
        onChange={event => setCustomGraphics({filters:event.currentTarget.value as GraphicsPreference})}>
        <option value="auto">Automático</option>
        <option value="cpu">Processador</option>
        <option value="gpu">Placa de vídeo</option>
        <option value="hybrid">Ambos</option>
      </select>
    </div>
    </fieldset>
    <fieldset>
      <legend>Diagnóstico local</legend>
      <label className="cs-pref">Registrar gestos nesta sessão
        <input type="checkbox" defaultChecked={sampleGestures()} onChange={e=>sampleGestures(e.target.checked)}/>
      </label>
      <small>Inclui posição e pressão do traço no log local. Essas amostras podem revelar partes do desenho.</small>
    </fieldset>
  </>
  );
}
