import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { tonalValue } from '../utils/tonalCurve';
import './LayerAdjustments.css';

export function LayerAdjustments({ id, close }: { id: string; close: () => void }) {
  const layer = useHarmonyStore(s => s.layers.find(l => l.id === id));
  const [blur, setBlur] = useState(layer?.effects?.blur ?? 0);
  const [mid, setMid] = useState(layer?.effects?.curveMid ?? 128);
  const dialog = useRef<HTMLDialogElement>(null);
  const editable = layer?.type === 'drawing' && !layer.locked;
  useLayoutEffect(() => {
    if (!editable) { close(); return; }
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, [editable]);

  if (!editable) return null;
  const changed = blur !== (layer.effects?.blur ?? 0) || mid !== (layer.effects?.curveMid ?? 128);
  const points = Array.from({length:256}, (_, x) => x + ',' + (255 - tonalValue(x, mid))).join(' ');

  return createPortal(
    <dialog className="layer-adjustments" ref={dialog} aria-labelledby="adjust-title"
      onCancel={e => { e.preventDefault(); close(); }}
      onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
      <form onSubmit={e => {
        e.preventDefault();
        if (changed) useHarmonyStore.getState().setLayerEffects(id, { blur, curveMid: mid });
        close();
      }}>
        <h2 id="adjust-title">Ajustes da camada</h2>
        <p title={layer.name}>{layer.name}</p>
        <label>Desfoque gaussiano <output>{blur} px</output>
          <input aria-label="Desfoque gaussiano" type="range" min={0} max={Math.max(100,layer.effects?.blur ?? 0)}
            step={0.5} value={blur} onChange={e => setBlur(e.target.valueAsNumber)}/>
        </label>
        <strong>Curva tonal</strong>
        <svg viewBox="-7 -7 269 269" role="img" aria-label={'Curva tonal de 0 a 255, ponto médio em ' + mid}>
          <path d="M0 0H255V255H0Z M0 127H255 M128 0V255" stroke="var(--border-light)" fill="none"/>
          <path d="M0 255L255 0" stroke="var(--text-muted)" strokeDasharray="5 5"/>
          <polyline points={points} stroke="var(--signal)" strokeWidth="3" fill="none"/>
          <g fill="var(--signal)">
            <circle cx="0" cy="255" r="4"/><circle cx="128" cy={255-mid} r="6"/><circle cx="255" cy="0" r="4"/>
          </g>
        </svg>
        <label>Ponto médio <output>{mid}</output>
          <input aria-label="Ponto médio" type="range" min={0} max={255} value={mid}
            onChange={e => setMid(e.target.valueAsNumber)}/>
        </label>
        <div>
          <button type="button" onClick={() => { setBlur(0); setMid(128); }}>Redefinir</button>
          <button type="button" onClick={close}>Cancelar</button>
          <button type="submit" disabled={!changed}>Aplicar</button>
        </div>
      </form>
    </dialog>, document.body
  );
}
