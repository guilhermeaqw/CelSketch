import { Minus, Plus, Scan } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { magnify } from './canvas/navigatorControls';

function framePaper() {
  const rect = document.querySelector('canvas[data-drawing-canvas]')?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return;
  const { canvasWidth: w, canvasHeight: h, rotation, setZoom, setPan } = useHarmonyStore.getState();
  const angle = rotation * Math.PI / 180;
  const x = Math.abs(Math.cos(angle)), y = Math.abs(Math.sin(angle));
  setZoom(.94 * Math.min(rect.width / (w*x + h*y), rect.height / (w*y + h*x)));
  setPan(0, 0);
}

export function CorteZoom() {
  const zoom = useHarmonyStore(s => s.zoom);
  const infinite = useHarmonyStore(s => s.infiniteCanvas);
  return <div className="corte-zoom" role="group" aria-label="Zoom">
    <button type="button" aria-label="Afastar" title="Afastar" onClick={()=>magnify(.8)}><Minus size={16}/></button>
    <button type="button" title="Zoom de 100%" onClick={()=>magnify(1/zoom)}>{Number((zoom*100).toPrecision(4))}%</button>
    <button type="button" aria-label="Aproximar" title="Aproximar" onClick={()=>magnify(1.25)}><Plus size={16}/></button>
    {!infinite && <button type="button" aria-label="Enquadrar tela" title="Enquadrar tela" onClick={framePaper}><Scan size={18}/></button>}
  </div>;
}
