import { useMemo, useRef, useState } from 'react';
import type { Limb, Study, SavedStudy, Vec } from '../../types/study';
import { dragVector, studyMesh } from '../../utils/studyMesh';

import { useHarmonyStore } from '../../store/useHarmonyStore';
import { resolveGraphics } from '../../utils/graphicsProfiles';
import { studyPreviewSize } from '../../utils/bitmapBudget';

type Region = Limb | 'head' | 'torso' | 'move' | 'turn' | 'light';
interface Props {
  initial: Study;
  transform: string;
  scale: number;
  point: (x: number, y: number) => { x: number; y: number };
  onDone: (study?: SavedStudy) => void;
  onCancel: () => void;
}
export default function StudyEditor({
  initial,
  transform,
  scale,
  point,
  onDone,
  onCancel,
}: Props) {
  const [s, set] = useState(initial);
  const [region, select] = useState<Region>('turn');
  const drag = useRef<{
    region: Region;
    x: number;
    y: number;
    initial: Study;
    anchor?: Vec;
  }>();
  const mesh = useMemo(() => studyMesh(s), [s]);
  function begin(e: React.PointerEvent, r: Region, anchor?: Vec) {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    select(r);
    drag.current = {
      region: r,
      x: e.clientX,
      y: e.clientY,
      initial: s,
      anchor,
    };
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const a = point(d.x, d.y),
      b = point(e.clientX, e.clientY),
      dx = b.x - a.x,
      dy = b.y - a.y,
      orig = d.initial;
    const u = (2 * dx) / orig.size,
      v = (2 * dy) / orig.size;
    switch (d.region) {
      case 'move':
        set({ ...orig, x: orig.x + dx, y: orig.y + dy });
        break;
      case 'light':
        set({ ...orig, light: [orig.light[0] + u * 2, orig.light[1] + v * 2] });
        break;
      case 'turn':
        set({
          ...orig,
          yaw: orig.yaw + u * 150,
          pitch: Math.max(-85, Math.min(85, orig.pitch - v * 100)),
        });
        break;
      case 'head':
        set({
          ...orig,
          headTurn: Math.max(-90, Math.min(90, orig.headTurn + u * 180)),
        });
        break;
      case 'torso':
        set({
          ...orig,
          lean: Math.max(-50, Math.min(50, orig.lean + u * 150)),
        });
        break;
      default: {
        const delta = dragVector(u, v, orig),
          base = d.anchor ?? orig.targets[d.region];
        const target: Vec = [
          base[0] + delta[0],
          base[1] + delta[1],
          base[2] + delta[2],
        ];
        set({ ...orig, targets: { ...orig.targets, [d.region]: target } });
      }
    }
  }
  const [previewFailed, setPreviewFailed] = useState(false);

  function encodePreview(size: number) {
    const canvas = document.createElement('canvas');
    try {
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx || ctx.isContextLost?.()) return;
      const k = canvas.width / 2;
      ctx.setTransform(k, 0, 0, k, k, k);
      for (const poly of mesh.polygons) {
        ctx.beginPath();
        poly.points.split(' ').forEach((pair, i) => {
          const [x, y] = pair.split(',').map(Number);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = ctx.strokeStyle = poly.color;
        ctx.lineWidth = 0.0015;
        ctx.fill();
        ctx.stroke();
      }
      const png = canvas.toDataURL('image/png');
      if (!ctx.isContextLost?.() && png.startsWith('data:image/png;base64,')) return png;
    } catch {
      // Allocation or PNG encoding can fail under memory pressure.
      return;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  function lock() {
    const {performanceMode, customGraphics} = useHarmonyStore.getState();
    const eco = !resolveGraphics(performanceMode, customGraphics).studyDetail;
    const size = studyPreviewSize(s.size, eco);
    const preview = encodePreview(size) ?? encodePreview(Math.floor(size / 2));
    if (!preview) {
      setPreviewFailed(true);
      return;
    }
    onDone({ ...s, preview });
  }
  const tool = region === 'move' || region === 'light' ? region : 'turn';
  return (
    <>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 4,
          touchAction: 'none',
        }}
        onPointerDown={(e) => begin(e, tool)}
        onPointerMove={move}
        onPointerUp={() => (drag.current = undefined)}
        onPointerCancel={() => (drag.current = undefined)}
      >
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transformOrigin: '0 0',
            transform,
          }}
        >
          <svg
            viewBox="-1 -1 2 2"
            style={{
              position: 'absolute',
              left: s.x - s.size / 2,
              top: s.y - s.size / 2,
              width: s.size,
              height: s.size,
              overflow: 'visible',
            }}
          >
            <g opacity={s.opacity}>
              {mesh.polygons.map((p, i) => (
                <polygon
                  key={i}
                  points={p.points}
                  fill={p.color}
                  stroke={p.color}
                  strokeWidth=".0015"
                />
              ))}
            </g>
            {tool === 'turn' &&
              mesh.handles.map((h) => (
                <circle
                  key={h.id}
                  data-pose-handle={h.id}
                  cx={h.pos[0]}
                  cy={h.pos[1]}
                  r={Math.min(0.065, Math.max(0.019, 13 / (s.size * scale)))}
                  fill="#283644"
                  stroke="#a5d6ff"
                  strokeWidth=".007"
                  onPointerDown={(e) => begin(e, h.id, s.targets[h.id as Limb])}
                />
              ))}
          </svg>
        </div>
      </div>
      <section className="study-controls">
        <select
          aria-label="Modelo"
          value={s.model}
          onChange={(e) => {
            set({ ...s, model: e.target.value as Study['model'] });
            select('turn');
          }}
        >
          <option value="head">Cabeça de planos · Asaro</option>
          <option value="figure">Manequim anime</option>
        </select>
        <div>
          {(['turn', 'move', 'light'] as const).map((r, i) => (
            <button key={r} aria-pressed={tool === r} onClick={() => select(r)}>
              {['Girar', 'Mover', 'Luz'][i]}
            </button>
          ))}
        </div>
        {s.model === 'figure' && (
          <div>
            {[0, 40, 90].map((angle, i) => (
              <button
                key={angle}
                onClick={() => set({ ...s, yaw: angle, pitch: 0 })}
              >
                {['Frente', '¾', 'Perfil'][i]}
              </button>
            ))}
          </div>
        )}
        {region in s.bends && (
          <label>
            Dobra
            <input
              type="range"
              min="-180"
              max="180"
              value={s.bends[region as Limb]}
              onChange={(e) =>
                set({ ...s, bends: { ...s.bends, [region]: +e.target.value } })
              }
            />
          </label>
        )}
        <label>
          Escala
          <input
            type="range"
            min={Math.min(initial.size * 0.2, s.size)}
            max={Math.max(initial.size * 2, s.size)}
            value={s.size}
            onChange={(e) => set({ ...s, size: +e.target.value })}
          />
        </label>
        <label>
          Luz
          <input
            type="range"
            min="0"
            max="1"
            step=".01"
            value={s.intensity}
            onChange={(e) => set({ ...s, intensity: +e.target.value })}
          />
        </label>
        <label>
          Opacidade
          <input
            type="range"
            min=".05"
            max="1"
            step=".01"
            value={s.opacity}
            onChange={(e) => set({ ...s, opacity: +e.target.value })}
          />
        </label>
        {previewFailed && (
          <span role="alert">Não foi possível gerar a prévia. Tente novamente ou cancele para voltar ao desenho.</span>
        )}
        <div>
          <button data-lock-reference onClick={lock}>
            Fixar
          </button>
          <button onClick={onCancel}>Cancelar</button>
          {'preview' in initial && (
            <button onClick={() => onDone()}>Remover</button>
          )}
        </div>
      </section>
    </>
  );
}
