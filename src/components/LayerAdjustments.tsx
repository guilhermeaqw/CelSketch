import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { tonalPoints, tonalTable, type TonePoint } from '../utils/tonalCurve';
import './LayerAdjustments.css';

export function LayerAdjustments({ id, close }: { id: string; close: () => void }) {
  const layer = useHarmonyStore(s => s.layers.find(l => l.id === id));
  const [blur, setBlur] = useState(layer?.effects?.blur ?? 0);
  const [initial] = useState(() => tonalPoints(layer?.effects?.curveMid, layer?.effects?.curvePoints));
  const [knots, setKnots] = useState(initial);
  const [selected, select] = useState(0);
  const drag = useRef<{ pointer:number; index:number; dx:number; dy:number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const editable = layer?.type === 'drawing' && !layer.locked;
  useLayoutEffect(() => {
    if (!editable) { close(); return; }
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, [editable]);

  if (!editable) return null;
  const changed = blur !== (layer.effects?.blur ?? 0) || JSON.stringify(knots) !== JSON.stringify(initial);
  const table = tonalTable(128, knots);
  const points = Array.from(table, (y,x) => x + ',' + (255-y)).join(' ');
  const active = knots[selected];
  const legacy = knots.length === 1 && knots[0][0] === 128;
  const limits = (index:number) => [(knots[index-1]?.[0] ?? 0)+1, (knots[index+1]?.[0] ?? 255)-1];

  function move(index:number, x:number, y:number) {
    const [min,max] = limits(index);
    const next = knots.slice();
    next[index] = [Math.max(min,Math.min(max,Math.round(x))), Math.max(0,Math.min(255,Math.round(y)))];
    setKnots(next);
  }
  function remove(index:number) {
    if (!knots[index]) return;
    drag.current = null;
    setKnots(knots.filter((_,i) => i !== index));
    select(Math.max(0,index-1));
  }
  function position(e:React.PointerEvent<SVGSVGElement>):TonePoint {
    const point = new DOMPoint(e.clientX,e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse());
    return [point.x,255-point.y];
  }
  function endDrag(e:React.PointerEvent<SVGSVGElement>) {
    if (drag.current?.pointer === e.pointerId) drag.current = null;
  }
  function begin(e:React.PointerEvent<SVGSVGElement>) {
    if (drag.current || (e.button !== 0 && e.button !== 2)) return;
    const [x,y] = position(e);
    let index = -1, distance = 12;
    knots.forEach(([a,b],i) => {
      const d = Math.hypot(a-x,b-y);
      if (d < distance) { distance = d; index = i; }
    });
    if (e.button === 2) { remove(index); return; }
    let dx = 0, dy = 0;
    if (index < 0) {
      const input = Math.round(x);
      if (input <= 0 || input >= 255 || y < 0 || y > 255) return;
      index = knots.findIndex(([a]) => a >= input);
      if (index < 0) index = knots.length;
      const next = knots.slice();
      next.splice(index, knots[index]?.[0] === input ? 1 : 0, [input,Math.round(y)]);
      setKnots(next);
    } else {
      dx = knots[index][0]-x;
      dy = knots[index][1]-y;
    }
    select(index);
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {pointer:e.pointerId,index,dx,dy};
  }

  return createPortal(
    <dialog className="layer-adjustments" ref={dialog} aria-labelledby="adjust-title"
      onCancel={e => { e.preventDefault(); close(); }}
      onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
      <form onSubmit={e => {
        e.preventDefault();
        if (changed) useHarmonyStore.getState().setLayerEffects(id, {
          blur, curveMid: table[128], curvePoints: legacy || !knots.length ? undefined : knots
        });
        close();
      }}>
        <h2 id="adjust-title">Ajustes da camada</h2>
        <p title={layer.name}>{layer.name}</p>
        <label>Desfoque gaussiano <output>{blur} px</output>
          <input aria-label="Desfoque gaussiano" type="range" min={0} max={Math.max(100,layer.effects?.blur ?? 0)}
            step={0.5} value={blur} onChange={e => setBlur(e.target.valueAsNumber)}/>
        </label>
        <strong>Curva tonal</strong>
        <svg viewBox="-10 -10 275 275" role="group" tabIndex={0} aria-label="Curva tonal"
          aria-describedby="tone-help" onContextMenu={e => e.preventDefault()}
          onPointerDown={begin}
          onPointerMove={e => {
            const d = drag.current;
            if (!d || d.pointer !== e.pointerId) return;
            const [x,y] = position(e);
            move(d.index,x+d.dx,y+d.dy);
          }}
          onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
          onKeyDown={e => {
            if (!active) return;
            const step = e.shiftKey ? 10 : 1;
            const [x,y] = active;
            switch (e.key) {
              case 'PageUp': select(Math.min(knots.length-1,selected+1)); break;
              case 'PageDown': select(Math.max(0,selected-1)); break;
              case 'Delete': case 'Backspace': remove(selected); break;
              case 'ArrowLeft': move(selected,x-step,y); break;
              case 'ArrowRight': move(selected,x+step,y); break;
              case 'ArrowUp': move(selected,x,y+step); break;
              case 'ArrowDown': move(selected,x,y-step); break;
              default: return;
            }
            e.preventDefault();
          }}>
          <path d="M0 0H255V255H0Z M0 64H255 M0 127H255 M0 191H255 M64 0V255 M128 0V255 M191 0V255" stroke="var(--border-light)" fill="none"/>
          <path d="M0 255L255 0" stroke="var(--text-muted)" strokeDasharray="5 5"/>
          <polyline points={points} stroke="var(--signal)" strokeWidth="3" fill="none"/>
          <g fill="var(--signal)">
            <circle cx="0" cy="255" r="4"/><circle cx="255" cy="0" r="4"/>
            {knots.map(([x,y],i) => <circle className="tone-knot" key={i} cx={x} cy={255-y}
              r={i===selected ? 7 : 5} stroke={i===selected ? 'white' : 'var(--bg-input)'} strokeWidth="2"/>)}
          </g>
        </svg>
        <small id="tone-help">Clique para adicionar, arraste para mover e use Delete ou o botão direito para remover.</small>
        {active && <>
          <div className="tone-tools">
            <output>Entrada {active[0]}</output>
            <button type="button" onClick={() => remove(selected)}>Remover ponto</button>
          </div>
          <label>{legacy ? 'Ponto médio' : 'Saída'} <output>{active[1]}</output>
            <input aria-label={legacy ? 'Ponto médio' : 'Saída'} type="range" min={0} max={255} value={active[1]}
              onChange={e => move(selected,active[0],e.target.valueAsNumber)}/>
          </label>
        </>}
        <div>
          <button type="button" onClick={() => { setBlur(0); setKnots([[128,128]]); select(0); }}>Redefinir</button>
          <button type="button" onClick={close}>Cancelar</button>
          <button type="submit" disabled={!changed}>Aplicar</button>
        </div>
      </form>
    </dialog>, document.body
  );
}
