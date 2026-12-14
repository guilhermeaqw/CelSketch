import { Spline } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

const adjustmentKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

export function StabilizerControl() {
  const value = useHarmonyStore(s => s.brushSmoothing);
  const setValue = useHarmonyStore(s => s.setBrushSmoothing);
  return (
    <label className="stabilizer-control" title="Estabilizador do traço · 0% desativa">
      <Spline size={14} aria-hidden="true" />
      <span>Estabilizador</span>
      <input type="range" min={0} max={100} step={1} value={value}
        aria-label="Estabilizador do traço" aria-valuetext={value ? value + '%' : 'Desativado'}
        onChange={event => setValue(event.currentTarget.valueAsNumber)}
        onKeyDown={event => {
          // Native range navigation must not advance the timeline.
          if (adjustmentKeys.has(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
            event.stopPropagation();
          }
        }}
        onPointerUp={event => event.currentTarget.blur()}
      />
      <output aria-hidden="true">{value}%</output>
    </label>
  );
}
