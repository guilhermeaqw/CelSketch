import { useEffect, useRef, useState } from 'react';
import type { Point, Stroke } from '../../types/harmony';
import { preference, remember } from '../../store/illustration';
import { hasAnyBlockingModal } from '../../store/storeHelpers';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { isTextEditingTarget } from '../../utils/appUtils';
import { formatShortcutLabel, keyboardEventToCombo } from '../../utils/shortcuts';
import { commandOwner } from '../commandKeys';
import { toolShortcutConflict } from '../toolShortcutConflict';

export type EllipseGuide = { x:number; y:number; rx:number; ry:number; angle:number };
const radians = Math.PI / 180;
const shortcutKey = 'ellipseRuler.shortcut';
export const ELLIPSE_RULER_EVENT = 'celsketch:toggle-ellipse-ruler';

// Freeze geometry for this stroke. Interpolate short arcs across sparse tablet samples.
export function beginEllipseStroke(guide:EllipseGuide, stroke:Stroke) {
  const first = stroke.points[0];
  if (!first || !['brush','pencil','eraser'].includes(stroke.tool)) return null;
  const { x, y, rx, ry, angle } = guide;
  if (!(rx > 0 && ry > 0) || !Object.values(guide).every(Number.isFinite)) return null;
  const c = Math.cos(angle*radians), s = Math.sin(angle*radians);
  let phase = 0;
  function parameter(p:Point) {
    const dx = p.x-x, dy = p.y-y;
    if (Math.hypot(dx,dy) < 1e-6) return phase;
    return Math.atan2((dy*c-dx*s)/ry, (dx*c+dy*s)/rx);
  }
  function place(p:Point, t:number) {
    const u = rx*Math.cos(t), v = ry*Math.sin(t);
    p.x = x + c*u - s*v;
    p.y = y + s*u + c*v;
  }
  phase = parameter(first);
  place(first, phase);
  stroke.smoothing = 0;
  const step = Math.sqrt(2/Math.max(rx,ry));
  return (samples:Point[]) => {
    for (const sample of samples) {
      const target = parameter(sample);
      const delta = Math.atan2(Math.sin(target-phase), Math.cos(target-phase));
      const previous = stroke.points[stroke.points.length-1];
      const count = Math.min(512, Math.max(1, Math.ceil(Math.abs(delta)/step)));
      for (let i=1; i<=count; i++) {
        const f = i/count;
        const point = { ...sample };
        if (previous.pressure !== undefined && sample.pressure !== undefined)
          point.pressure = previous.pressure + (sample.pressure-previous.pressure)*f;
        if (previous.elapsedMs !== undefined && sample.elapsedMs !== undefined)
          point.elapsedMs = previous.elapsedMs + (sample.elapsedMs-previous.elapsedMs)*f;
        place(point, phase + delta*f);
        stroke.points.push(point);
      }
      phase = target;
    }
  };
}

export function drawEllipseRuler(ctx:CanvasRenderingContext2D, guide:EllipseGuide|null) {
  if (!guide) return;
  const { x,y,rx,ry,angle } = guide;
  const { a,b } = ctx.getTransform();
  const unit = 1/Math.max(.001, Math.hypot(a,b));
  const path = new Path2D();
  path.ellipse(x,y,rx,ry,angle*radians,0,2*Math.PI);
  path.moveTo(x-5*unit,y);
  path.lineTo(x+5*unit,y);
  path.moveTo(x,y-5*unit);
  path.lineTo(x,y+5*unit);
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 3*unit;
  ctx.strokeStyle = '#102230aa';
  ctx.stroke(path);
  ctx.setLineDash([6*unit,3*unit]);
  ctx.lineWidth = 1.5*unit;
  ctx.strokeStyle = '#78e4ff';
  ctx.stroke(path);
  ctx.restore();
}

function conflict(combo:string) {
  if (['shift+f6','alt+shift+g'].includes(combo)) return 'Combinação reservada pelo editor.';
  return commandOwner(combo) ? 'Atalho de menu ou painel em uso.'
    : toolShortcutConflict(null, combo, useHarmonyStore.getState().customShortcuts);
}

const fields = { x:'Centro X', y:'Centro Y', rx:'Raio X', ry:'Raio Y', angle:'Ângulo (°)' };

export function useEllipseRuler(width:number, height:number, busy=false) {
  const defaults = () => ({
    x:Math.round(width/2), y:Math.round(height/2),
    rx:Math.max(1,Math.round(width/4)), ry:Math.max(1,Math.round(height/4)), angle:0
  });
  const [shape,setShape] = useState<EllipseGuide>(defaults);
  const [enabled,setEnabled] = useState(false);
  const [editing,setEditing] = useState(false);
  const [draft,setDraft] = useState<{key:keyof EllipseGuide; value:string} | null>(null);
  const [error,setError] = useState('');
  useEffect(() => {
    setShape(defaults());
    setDraft(null);
  },[width,height]);
  useEffect(() => {
    if (!enabled || busy) {
      setEditing(false);
      setDraft(null);
      setError('');
    }
  },[enabled,busy]);
  const [shortcut,setShortcut] = useState(() => {
    const value = preference<unknown>(shortcutKey,'shift+o');
    return typeof value === 'string' && value ? value : 'shift+o';
  });
  const append = useRef<ReturnType<typeof beginEllipseStroke>>(null);
  useEffect(() => {
    function fromMenu(event:Event) {
      if (busy) return;
      const detail = (event as CustomEvent<boolean | {enabled?:boolean}>).detail;
      const requested = typeof detail === 'boolean' ? detail : detail?.enabled;
      setEnabled(value => typeof requested === 'boolean' ? requested : !value);
    }
    function handle(e:KeyboardEvent) {
      if (busy || editing || e.defaultPrevented || e.isComposing ||
          keyboardEventToCombo(e) !== shortcut || isTextEditingTarget(e.target) ||
          isTextEditingTarget(document.activeElement)) return;
      const state = useHarmonyStore.getState();
      if (state.showWelcome || hasAnyBlockingModal(state) || conflict(shortcut) ||
          document.querySelector('dialog[open],[aria-modal="true"],[role="dialog"],.modal-overlay')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) setEnabled(value => !value);
    }
    window.addEventListener(ELLIPSE_RULER_EVENT,fromMenu);
    window.addEventListener('keydown',handle,true);
    return () => {
      window.removeEventListener(ELLIPSE_RULER_EVENT,fromMenu);
      window.removeEventListener('keydown',handle,true);
    };
  },[shortcut,busy,editing]);

  const guide = enabled ? shape : null;
  const warning = enabled && (error || conflict(shortcut));
  const controls = enabled && (
    <fieldset disabled={busy} aria-label="Régua de elipse"
      style={{display:'grid',gap:6,padding:8,border:0,margin:0,background:'var(--bg-panel)',color:'var(--text-main)'}}
      onPointerDown={e => e.stopPropagation()}>
      <button type="button" onClick={() => setEnabled(false)}>
        Desativar régua de elipse
      </button>
        {(Object.keys(fields) as (keyof EllipseGuide)[]).map(key => {
          const min = key === 'rx' || key === 'ry' ? 1 : -1000000;
          return <label key={key} style={{display:'flex',justifyContent:'space-between',gap:8}}>
            {fields[key]}
            <input className="harmony-input" style={{width:85}} type="number" min={min} max={1000000}
              value={draft?.key === key ? draft.value : shape[key]} onBlur={() => setDraft(null)}
              onChange={e => {
                setDraft({key,value:e.currentTarget.value});
                const n = e.currentTarget.valueAsNumber;
                if (Number.isFinite(n)) setShape({...shape,[key]:Math.max(min,Math.min(1000000,n))});
              }}/>
          </label>;
        })}
        <button type="button" onClick={() => setShape(defaults())}>Restaurar elipse</button>
      <input readOnly aria-label="Atalho da régua de elipse" className="harmony-input"
        value={editing ? 'Pressione o atalho' : formatShortcutLabel(shortcut)}
        onFocus={() => setEditing(true)} onBlur={() => { setEditing(false); setError(''); }}
        onKeyDown={e => {
          if (e.key === 'Tab') return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') return e.currentTarget.blur();
          const combo = keyboardEventToCombo(e.nativeEvent);
          if (!combo || e.repeat) return;
          const warning = conflict(combo);
          if (warning) return setError(warning);
          remember(shortcutKey,combo);
          setShortcut(combo);
          e.currentTarget.blur();
        }}/>
      {warning && <small role="status">{warning}</small>}
    </fieldset>
  );
  return { guide, controls, append, begin(stroke:Stroke) {
    append.current = guide ? beginEllipseStroke(guide,stroke) : null;
  }};
}
