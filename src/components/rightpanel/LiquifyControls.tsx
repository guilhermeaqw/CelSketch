import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../../store/useHarmonyStore';

export function LiquifyControls() {
  const { liquifyMode, liquifySize, liquifyStrength } = useHarmonyStore(useShallow(s => ({
    liquifyMode: s.liquifyMode,
    liquifySize: s.liquifySize,
    liquifyStrength: s.liquifyStrength
  })));
  const { setLiquifyMode, setLiquifySize, setLiquifyStrength } = useHarmonyStore.getState();

  return (
    <div className="prop-group">
      <div style={{ fontSize: 11, fontWeight: 600, color: '#eee', marginBottom: 8 }}>
        Liquify / Deformar (J)
      </div>

      <div className="prop-label">
        <span>Modo</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, marginBottom: 4 }}>
        <button
          onClick={() => setLiquifyMode('push')}
          className={`icon-btn ${liquifyMode === 'push' ? 'active' : ''}`}
          style={{ justifyContent: 'center' }}
        >
          Empurrar
        </button>
        <button
          onClick={() => setLiquifyMode('expand')}
          className={`icon-btn ${liquifyMode === 'expand' ? 'active' : ''}`}
          style={{ justifyContent: 'center' }}
        >
          Inflar
        </button>
        <button
          onClick={() => setLiquifyMode('pinch')}
          className={`icon-btn ${liquifyMode === 'pinch' ? 'active' : ''}`}
          style={{ justifyContent: 'center' }}
        >
          Comprimir
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginBottom: 10 }}>
        <button
          onClick={() => setLiquifyMode('twirl_cw')}
          className={`icon-btn ${liquifyMode === 'twirl_cw' ? 'active' : ''}`}
          style={{ justifyContent: 'center' }}
        >
          Girar ↻
        </button>
        <button
          onClick={() => setLiquifyMode('twirl_ccw')}
          className={`icon-btn ${liquifyMode === 'twirl_ccw' ? 'active' : ''}`}
          style={{ justifyContent: 'center' }}
        >
          Girar ↺
        </button>
      </div>

      <div className="prop-label">
        <span>Tamanho da Área</span>
        <span>{liquifySize} px</span>
      </div>
      <input
        type="range"
        min={20}
        max={300}
        value={liquifySize}
        onChange={(e) => setLiquifySize(Number(e.target.value))}
        className="harmony-slider"
      />

      <div className="prop-label" style={{ marginTop: 8 }}>
        <span>Força</span>
        <span>{liquifyStrength}%</span>
      </div>
      <input
        type="range"
        min={10}
        max={100}
        value={liquifyStrength}
        onChange={(e) => setLiquifyStrength(Number(e.target.value))}
        className="harmony-slider"
      />
    </div>
  );
}
