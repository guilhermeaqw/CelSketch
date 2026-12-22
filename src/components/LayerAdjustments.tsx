import { defaultOutline } from '../utils/layerOutline';
import { usePostComparison } from './canvas/postComparison';
import { PostProcessModal } from './PostProcessModal';
import { useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { tonalPoints, tonalTable, type TonePoint } from '../utils/tonalCurve';
import { getInterpolatedLayerTransform, preloadFrameImages, renderFrameToCanvas } from '../utils/canvasRenderer';
import type { LayerEffects } from '../types/harmony';
import { viewportLayer } from './canvas/infiniteView';
import './LayerAdjustments.css';

function AdjustmentPreview({ id, draft }: { id: string; draft: LayerEffects }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [original, showOriginal] = useState(false);
  const layers = useHarmonyStore(s => s.layers);
  const frame = useHarmonyStore(s => s.currentFrame);
  const width = useHarmonyStore(s => s.canvasWidth);
  const height = useHarmonyStore(s => s.canvasHeight);
  const [revision, refresh] = useState(0);
  useLayoutEffect(() => {
    if (original) return;
    const target = layers.find(l => l.id === id);
    if (!target) return;
    const preview = (stack: typeof layers) =>
      stack.map(l => l === target ? { ...l, effects: draft } : l);
    usePostComparison.setState({preview});
    return () => {
      if (usePostComparison.getState().preview === preview) usePostComparison.setState({preview:undefined});
    };
  }, [original, id, draft, layers]);

  useEffect(() => {
    let disposed = false;
    preloadFrameImages(layers, frame, frame).then(() => {
      if (!disposed) refresh(n => n + 1);
    });
    return () => { disposed = true; };
  }, [layers, frame]);

  useEffect(() => {
    // A bounded preview surface keeps drafts out of the document and its undo history.
    const request = requestAnimationFrame(() => {
      const target = canvas.current;
      if (!target || !width || !height) return;
      const scale = Math.min(1, 960 / width, 800 / height);
      const view = new DOMMatrix().scale(scale);
      const stack = original ? layers : layers.map(layer => layer.id === id ? { ...layer, effects:draft } : layer);
      renderFrameToCanvas(target, stack, frame, Math.max(1, Math.round(width * scale)),
        Math.max(1, Math.round(height * scale)), '#fff', false, null, undefined, {
          scale,
          painter: layer => viewportLayer(view, width, height, getInterpolatedLayerTransform(layer, frame)).paintCommitted
        });
    });
    return () => cancelAnimationFrame(request);
  }, [id, draft, original, frame, layers, width, height, revision]);

  return <section className="adjust-preview" aria-label="Prévia da composição">
    <header>
      <strong>{original ? 'Original' : 'Prévia ao vivo'} · Quadro {frame}</strong>
      <button type="button" aria-pressed={original} onClick={() => showOriginal(!original)}>
        {original ? 'Ver prévia' : 'Ver original'}
      </button>
    </header>
    <canvas ref={canvas} aria-label="Composição do quadro atual" />
  </section>;
}

export function LayerAdjustments({ id, close }: { id: string; close: () => void }) {
  const layer = useHarmonyStore(s => s.layers.find(l => l.id === id));
  const [outline,setOutline]=useState(layer?.effects?.outline ?? defaultOutline);
  const [blur, setBlur] = useState(layer?.effects?.blur ?? 0);
  const [glow, setGlow] = useState(layer?.effects?.glow ?? 0);
  const [glowColor, setGlowColor] = useState(layer?.effects?.glowColor ?? '#38bdf8');
  const [dropShadow, setShadow] = useState(layer?.effects?.dropShadow ?? false);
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


  const table = useMemo(()=>tonalTable(128, knots),[knots]);
  const points = Array.from(table, (y,x) => x + ',' + (255-y)).join(' ');
  const active = knots[selected];
  const legacy = knots.length === 1 && knots[0][0] === 128;
  const draft = useMemo<LayerEffects>(() => ({
    ...layer?.effects, outline:outline===defaultOutline ? undefined : outline, glow, glowColor, dropShadow,
    blur, curveMid: table[128], curvePoints: legacy || !knots.length ? undefined : knots
  }), [layer?.effects, outline, glow, glowColor, dropShadow, blur, table, knots, legacy]);
  if (!editable) return null;
  if (layer.postProcess) return createPortal(
    <dialog ref={dialog} className="post-layer-editor" aria-label="Pós-produção" onCancel={close}>
      <header className="post-layer-title"><strong title={layer.name}>{layer.name}</strong><button type="button" aria-label="Fechar" onClick={close}>×</button></header>
      <PostProcessModal layerId={id}/>
    </dialog>, document.body);
  const changed = JSON.stringify(outline)!==JSON.stringify(layer.effects?.outline ?? defaultOutline) || glow !== (layer.effects?.glow ?? 0) || dropShadow !== !!layer.effects?.dropShadow ||
    glowColor !== (layer.effects?.glowColor ?? '#38bdf8') || blur !== (layer.effects?.blur ?? 0) ||
    JSON.stringify(knots.length ? knots : [[128,128]]) !== JSON.stringify(initial);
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
      <AdjustmentPreview id={id} draft={draft} />
      <form onSubmit={e => {
        e.preventDefault();
        const store = useHarmonyStore.getState();
        const target = store.layers.find(l => l.id === id);
        if (changed && target?.type === 'drawing' && !target.locked && target.effects === layer.effects) {
          store.setLayerEffects(id, draft);
        }
        close();
      }}>
        <h2 id="adjust-title">Ajustes da camada</h2>
        <p title={layer.name}>{layer.name}</p>
        {!layer.adjustment && !layer.paintMask && <section className="layer-outline">
          <label>Contorno externo<input type="checkbox" checked={outline.enabled}
            onChange={e=>setOutline({...outline,enabled:e.target.checked})}/></label>
          {outline.enabled && <>
            <label>Cor do contorno<input type="color" value={outline.color}
              onChange={e=>setOutline({...outline,color:e.target.value})}/></label>
            <label>Espessura <output>{outline.width} px</output>
              <input type="range" aria-label="Espessura do contorno" min={1} max={128} value={outline.width}
                onChange={e=>setOutline({...outline,width:e.target.valueAsNumber})}/>
            </label>
            <label>Desfoque do contorno <output>{outline.blur} px</output>
              <input type="range" aria-label="Desfoque do contorno" min={0} max={64} step={0.5} value={outline.blur}
                onChange={e=>setOutline({...outline,blur:e.target.valueAsNumber})}/>
            </label>
          </>}
        </section>}
        <label>Desfoque gaussiano <output>{blur} px</output>
          <input aria-label="Desfoque gaussiano" type="range" min={0} max={Math.max(100,layer.effects?.blur ?? 0)}
            step={0.5} value={blur} onChange={e => setBlur(e.target.valueAsNumber)}/>
        </label>
        {!layer.adjustment && <>
          <label>Brilho externo <output>{glow} px</output>
            <input type="range" aria-label="Brilho externo" min={0} max={Math.max(100,glow)} step={0.5}
              value={glow} onChange={e => setGlow(e.target.valueAsNumber)}/>
          </label>
          {glow > 0 && <label>Cor do brilho<input type="color" value={glowColor} onChange={e => setGlowColor(e.target.value)}/></label>}
          <label>Sombra projetada<input type="checkbox" checked={dropShadow} onChange={e => setShadow(e.target.checked)}/></label>
        </>}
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
        <div className="adjust-actions">
          <button type="button" onClick={() => { setBlur(0);
            if (!layer.adjustment) { setOutline(defaultOutline); setGlow(0); setShadow(false); setGlowColor('#38bdf8'); }
            setKnots([[128,128]]); select(0); }}>Redefinir</button>
          <button type="button" onClick={close}>Cancelar</button>
          <button type="submit" disabled={!changed}>Aplicar</button>
        </div>
      </form>
    </dialog>, document.body
  );
}
