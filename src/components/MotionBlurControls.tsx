import { useRef } from 'react';
import type { MotionDirection } from '../utils/blurUtils';

interface Props {
  angle: number;
  direction: MotionDirection;
  setAngle: (angle: number) => void;
  setDirection: (direction: MotionDirection) => void;
}

export function MotionBlurControls({ angle, direction, setAngle, setDirection }: Props) {
  const dialDragRef = useRef<boolean>(false);
  const dialRef = useRef<HTMLDivElement | null>(null);

  const updateAngleFromPointer = (clientX: number, clientY: number, snapShift: boolean) => {
    const rect = dialRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let deg = Math.round(((Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 360) % 360);
    if (snapShift) deg = (Math.round(deg / 15) * 15) % 360;
    setAngle(deg);
  };

  const angleRad = (angle * Math.PI) / 180;
  const dialR = 26;
  const dotX = 34 + Math.cos(angleRad) * dialR;
  const dotY = 34 + Math.sin(angleRad) * dialR;

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {/* Interactive 360° Compass Dial */}
        <div
          ref={dialRef}
          onPointerDown={(e) => {
            dialDragRef.current = true;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            updateAngleFromPointer(e.clientX, e.clientY, e.shiftKey);
          }}
          onPointerMove={(e) => {
            if (!dialDragRef.current) return;
            updateAngleFromPointer(e.clientX, e.clientY, e.shiftKey);
          }}
          onPointerUp={() => {
            dialDragRef.current = false;
          }}
          title="Arraste para escolher a direção do movimento (Shift trava de 15° em 15°)"
          style={{
            width: 68,
            height: 68,
            borderRadius: '50%',
            background: '#16181d',
            border: '1.5px solid #3c4250',
            position: 'relative',
            cursor: 'crosshair',
            flexShrink: 0
          }}
        >
          <svg width={68} height={68} style={{ display: 'block', pointerEvents: 'none' }}>
            <circle cx={34} cy={34} r={26} fill="none" stroke="#2c313d" strokeDasharray="3 3" />
            <line x1={34} y1={34} x2={dotX} y2={dotY} stroke="#38bdf8" strokeWidth={2} />
            {direction === 'both' && (
              <line
                x1={34}
                y1={34}
                x2={34 - Math.cos(angleRad) * dialR}
                y2={34 - Math.sin(angleRad) * dialR}
                stroke="rgba(56,189,248,0.45)"
                strokeWidth={1.5}
              />
            )}
            <circle cx={34} cy={34} r={2.5} fill="#94a3b8" />
            <circle cx={dotX} cy={dotY} r={4.5} fill="#38bdf8" stroke="#0f172a" strokeWidth={1.2} />
          </svg>
        </div>

        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 500 }}>Ângulo</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              <input
                type="number"
                min={0}
                max={360}
                value={angle}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (!Number.isNaN(n)) setAngle(((Math.round(n) % 360) + 360) % 360);
                }}
                style={{
                  width: 48,
                  background: '#15171b',
                  border: '1px solid #3c4049',
                  borderRadius: 4,
                  color: '#7dd3fc',
                  fontFamily: 'monospace',
                  fontSize: 11,
                  textAlign: 'right',
                  padding: '2px 4px'
                }}
              />
              <span style={{ color: '#9ca3af' }}>°</span>
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={360}
            value={angle}
            onChange={(e) => setAngle(Number(e.target.value))}
            style={{ width: '100%', accentColor: '#38bdf8' }}
          />
          <div style={{ display: 'flex', gap: 4 }}>
            {[0, 45, 90, 135].map((presetDeg) => (
              <button
                key={presetDeg}
                onClick={() => setAngle(presetDeg)}
                style={{
                  flex: 1,
                  padding: '2px 0',
                  fontSize: 10,
                  borderRadius: 4,
                  border: '1px solid ' + (angle === presetDeg ? '#38bdf8' : '#353944'),
                  background: angle === presetDeg ? 'rgba(56,189,248,0.2)' : '#252830',
                  color: angle === presetDeg ? '#e0f2fe' : '#9ca3af',
                  cursor: 'pointer'
                }}
              >
                {presetDeg}°
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Direction mode: Both / Forward / Backward */}
      <div>
        <div style={{ fontSize: 11, color: '#aaa', marginBottom: 4 }}>Direção do Rastro</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
          {(
            [
              ['both', 'Ambos'],
              ['forward', 'Frente →'],
              ['backward', '← Trás']
            ] as [MotionDirection, string][]
          ).map(([d, label]) => (
            <button
              key={d}
              onClick={() => setDirection(d)}
              style={{
                padding: '4px 4px',
                borderRadius: 5,
                border: '1px solid ' + (direction === d ? '#38bdf8' : '#3a3e4a'),
                background: direction === d ? 'rgba(56,189,248,0.2)' : '#252830',
                color: direction === d ? '#e0f2fe' : '#cbd5e1',
                fontSize: 11,
                cursor: 'pointer'
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
