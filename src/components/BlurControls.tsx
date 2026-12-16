import { MotionBlurControls } from './MotionBlurControls';
import type { BlurMode, MotionDirection, RadialStyle } from '../utils/blurUtils';

interface Props {
  mode: BlurMode;
  radius: number;
  angle: number;
  direction: MotionDirection;
  radialStyle: RadialStyle;
  centerX: number;
  centerY: number;
  setMode: (value: BlurMode) => void;
  setRadius: React.Dispatch<React.SetStateAction<number>>;
  setAngle: (value: number) => void;
  setDirection: (value: MotionDirection) => void;
  setRadialStyle: (value: RadialStyle) => void;
  setCenterX: (value: number) => void;
  setCenterY: (value: number) => void;
}

export function BlurControls({
  mode, radius, angle, direction, radialStyle, centerX, centerY,
  setMode, setRadius, setAngle, setDirection, setRadialStyle, setCenterX, setCenterY
}: Props) {
  return (
    <>
      {/* Blur Mode Tabs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
        {(
          [
            ['motion', 'Movimento'],
            ['gaussian', 'Gaussiano'],
            ['radial', 'Radial']
          ] as [BlurMode, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => {
              setMode(id);
              if (id === 'gaussian') setRadius((r) => Math.min(60, r));
            }}
            style={{
              padding: '6px 4px',
              borderRadius: 6,
              border: '1px solid ' + (mode === id ? '#38bdf8' : '#3a3e4a'),
              background: mode === id ? 'rgba(2, 132, 199, 0.32)' : '#262932',
              color: mode === id ? '#e0f2fe' : '#cbd5e1',
              fontWeight: mode === id ? 700 : 500,
              fontSize: 11.5,
              cursor: 'pointer'
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Distance / Radius / Strength */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
          <span style={{ fontWeight: 500 }}>
            {mode === 'motion' ? 'Distância (Velocidade)' : mode === 'gaussian' ? 'Raio (Desfoque)' : 'Força Radial'}
          </span>
          <span style={{ fontFamily: 'monospace', color: '#7dd3fc' }}>{Math.round(radius)} px</span>
        </div>
        <input
          type="range"
          min={0}
          max={mode === 'gaussian' ? 60 : 80}
          value={Math.round(radius)}
          onChange={(e) => setRadius(Number(e.target.value))}
          onDoubleClick={() => setRadius(18)}
          style={{ width: '100%', accentColor: '#38bdf8' }}
        />
      </div>

      {/* MOTION BLUR DIRECTIONAL CONTROLS (360° Interactive Dial + Forward/Both/Backward) */}
      {mode === 'motion' && (
        <MotionBlurControls angle={angle} direction={direction} setAngle={setAngle} setDirection={setDirection} />
      )}

      {/* RADIAL BLUR CONTROLS */}
      {mode === 'radial' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
            <button
              onClick={() => setRadialStyle('zoom')}
              style={{
                padding: '5px',
                borderRadius: 5,
                border: '1px solid ' + (radialStyle === 'zoom' ? '#38bdf8' : '#3a3e4a'),
                background: radialStyle === 'zoom' ? 'rgba(56,189,248,0.2)' : '#252830',
                color: radialStyle === 'zoom' ? '#e0f2fe' : '#cbd5e1',
                cursor: 'pointer',
                fontSize: 11.5
              }}
            >
              Zoom (Impacto)
            </button>
            <button
              onClick={() => setRadialStyle('spin')}
              style={{
                padding: '5px',
                borderRadius: 5,
                border: '1px solid ' + (radialStyle === 'spin' ? '#38bdf8' : '#3a3e4a'),
                background: radialStyle === 'spin' ? 'rgba(56,189,248,0.2)' : '#252830',
                color: radialStyle === 'spin' ? '#e0f2fe' : '#cbd5e1',
                cursor: 'pointer',
                fontSize: 11.5
              }}
            >
              Giro (Rotação)
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#aaa' }}>
                <span>Centro X</span>
                <span>{Math.round(centerX * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(centerX * 100)}
                onChange={(e) => setCenterX(Number(e.target.value) / 100)}
                style={{ width: '100%', accentColor: '#38bdf8' }}
              />
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#aaa' }}>
                <span>Centro Y</span>
                <span>{Math.round(centerY * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(centerY * 100)}
                onChange={(e) => setCenterY(Number(e.target.value) / 100)}
                style={{ width: '100%', accentColor: '#38bdf8' }}
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}
