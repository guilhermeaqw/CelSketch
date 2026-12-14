import { QuickBrush } from './QuickBrush';
import { StabilizerControl } from './StabilizerControl';
import { Minimize2 } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

export function FocusBrushControls({ onExit }: { onExit: () => void }) {
  const color = useHarmonyStore(s => s.activeColor);
  const setActiveColor = useHarmonyStore(s => s.setActiveColor);
  return (
    <div className="focus-brush-controls">
      <input type="color" aria-label="Cor ativa" value={color} onChange={e => setActiveColor(e.target.value)} />
      <QuickBrush />
      <StabilizerControl />
      <button className="icon-btn" title="Voltar ao editor (F8)" onClick={onExit}><Minimize2 size={15} /></button>
    </div>
  );
}
