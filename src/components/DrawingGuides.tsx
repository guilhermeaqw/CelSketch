import { Box, FlipHorizontal } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import './DrawingGuides.css';

const modes = ['Desativada', '1 ponto de fuga', '2 pontos de fuga', '3 pontos de fuga', 'Olho de peixe'];

export function DrawingGuides() {
  const mode = useHarmonyStore(s => s.perspectiveMode);
  const setMode = useHarmonyStore(s => s.setPerspectiveMode);
  const mirrored = useHarmonyStore(s => s.symmetryMode === 'vertical');
  const toggle = useHarmonyStore(s => s.toggleSymmetry);

  return <div className="tools-section drawing-guides" role="group" aria-label="Guias de desenho">
    <label className="tool-btn" data-enabled={mode !== 0} title={`Perspectiva — ${modes[mode]}`}>
      <Box size={16} aria-hidden="true"/>
      <span aria-hidden="true">{mode === 0 ? '▾' : mode === 4 ? '◉' : mode}</span>
      <select aria-label="Perspectiva" value={mode}
        onChange={event => setMode(Number(event.currentTarget.value) as typeof mode)}>
        {modes.map((name, index) => <option key={name} value={index}>{name}</option>)}
      </select>
    </label>
    <button type="button" className="tool-btn" title="Simetria vertical" aria-label="Simetria vertical"
      aria-pressed={mirrored} data-enabled={mirrored} onClick={toggle}>
      <FlipHorizontal size={16}/>
    </button>
  </div>;
}
