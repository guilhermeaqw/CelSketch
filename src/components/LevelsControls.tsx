interface Props {
  contrastOnly?: boolean;
  blackPoint: number;
  gamma: number;
  whitePoint: number;
  brightness: number;
  contrast: number;
  setBlackPoint: (value: number) => void;
  setGamma: (value: number) => void;
  setWhitePoint: (value: number) => void;
  setBrightness: (value: number) => void;
  setContrast: (value: number) => void;
}

export function LevelsControls({
  contrastOnly, blackPoint, gamma, whitePoint, brightness, contrast,
  setBlackPoint, setGamma, setWhitePoint, setBrightness, setContrast
}: Props) {
  return (
    <>
      {!contrastOnly && <>
      {/* Sombras (Black Point) */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
          <span>Sombras (Preto)</span>
          <span style={{ fontFamily: 'monospace', color: '#fbbf24' }}>{blackPoint}</span>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, whitePoint - 5)}
          value={blackPoint}
          onChange={(e) => setBlackPoint(Number(e.target.value))}
          onDoubleClick={() => setBlackPoint(0)}
          style={{ width: '100%', accentColor: '#f59e0b' }}
        />
      </div>

      {/* Meios-tons (Gamma) */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
          <span>Meios-tons (Gamma)</span>
          <span style={{ fontFamily: 'monospace', color: '#fbbf24' }}>{gamma.toFixed(2)}</span>
        </div>
        <input
          type="range"
          min={25}
          max={300}
          value={Math.round(gamma * 100)}
          onChange={(e) => setGamma(Number(e.target.value) / 100)}
          onDoubleClick={() => setGamma(1)}
          style={{ width: '100%', accentColor: '#f59e0b' }}
        />
      </div>

      {/* Altas Luzes (White Point) */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
          <span>Altas Luzes (Branco)</span>
          <span style={{ fontFamily: 'monospace', color: '#fbbf24' }}>{whitePoint}</span>
        </div>
        <input
          type="range"
          min={Math.min(255, blackPoint + 5)}
          max={255}
          value={whitePoint}
          onChange={(e) => setWhitePoint(Number(e.target.value))}
          onDoubleClick={() => setWhitePoint(255)}
          style={{ width: '100%', accentColor: '#f59e0b' }}
        />
      </div>

      <div style={{ height: 1, background: '#323640', margin: '2px 0' }} />

      {/* Brilho */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
          <span>Brilho</span>
          <span style={{ fontFamily: 'monospace', color: '#93c5fd' }}>{brightness > 0 ? `+${brightness}` : brightness}</span>
        </div>
        <input
          type="range"
          min={-100}
          max={100}
          value={brightness}
          onChange={(e) => setBrightness(Number(e.target.value))}
          onDoubleClick={() => setBrightness(0)}
          style={{ width: '100%', accentColor: '#3b82f6' }}
        />
      </div>

      </>}
      {/* Contraste */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
          <span>Contraste</span>
          <span style={{ fontFamily: 'monospace', color: '#93c5fd' }}>{contrast > 0 ? `+${contrast}` : contrast}</span>
        </div>
        <input
          type="range"
          min={-100}
          max={100}
          aria-label="Contraste"
          value={contrast}
          onChange={(e) => setContrast(Number(e.target.value))}
          onDoubleClick={() => setContrast(0)}
          style={{ width: '100%', accentColor: '#3b82f6' }}
        />
      </div>
    </>
  );
}
