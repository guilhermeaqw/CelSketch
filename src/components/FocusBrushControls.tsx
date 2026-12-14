import { StabilizerControl } from './StabilizerControl';
import { Minimize2 } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

export function FocusBrushControls({ onExit }: { onExit: () => void }) {
  const color = useHarmonyStore(s => s.activeColor);
  const erasing = useHarmonyStore(s => s.activeTool === 'eraser');
  const size = useHarmonyStore(s => erasing ? s.eraserSize : s.brushSize);
  const { setActiveColor, setBrushSize, setEraserSize } = useHarmonyStore.getState();
  return (
    <div className="focus-brush-controls">
      <input type="color" aria-label="Cor ativa" value={color} onChange={e => setActiveColor(e.target.value)} />
      <label><input aria-label="Tamanho em pixels" type="number" min={1} max={200} value={size}
        onChange={e => { if (e.target.validity.valid && e.target.value) (erasing ? setEraserSize : setBrushSize)(Number(e.target.value)); }} /> px</label>
      <StabilizerControl />
      <button className="icon-btn" title="Voltar ao editor (F8)" onClick={onExit}><Minimize2 size={15} /></button>
    </div>
  );
}
