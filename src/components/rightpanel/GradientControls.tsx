import { OpacityValue } from '../OpacityValue';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../../store/useHarmonyStore';

export function GradientControls() {
  const {
    activeColor,
    secondaryColor,
    brushOpacity,
    gradientMode,
    gradientToTransparent
  } = useHarmonyStore(useShallow(s => ({
    activeColor: s.activeColor,
    secondaryColor: s.secondaryColor,
    brushOpacity: s.brushOpacity,
    gradientMode: s.gradientMode,
    gradientToTransparent: s.gradientToTransparent
  })));
  const { setBrushOpacity, setGradientMode, setGradientToTransparent } = useHarmonyStore.getState();

  return (
    <div className="prop-group" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: '#eee' }}>Degradê (Gradiente)</div>

      <div>
        <div className="prop-label">
          <span>Tipo</span>
        </div>
        <div style={{ display: 'flex', gap: 5 }}>
          <button
            onClick={() => setGradientMode('linear')}
            className={`icon-btn ${gradientMode === 'linear' ? 'active' : ''}`}
            style={{ flex: 1, justifyContent: 'center' }}
          >
            Linear
          </button>
          <button
            onClick={() => setGradientMode('radial')}
            className={`icon-btn ${gradientMode === 'radial' ? 'active' : ''}`}
            style={{ flex: 1, justifyContent: 'center' }}
          >
            Radial
          </button>
        </div>
      </div>

      <div>
        <div className="prop-label">
          <span>Estilo de Cor</span>
        </div>
        <div style={{ display: 'flex', gap: 5 }}>
          <button
            onClick={() => setGradientToTransparent(true)}
            className={`icon-btn ${gradientToTransparent ? 'active' : ''}`}
            style={{ flex: 1, justifyContent: 'center', fontSize: 10.5 }}
          >
            Cor → Transp.
          </button>
          <button
            onClick={() => setGradientToTransparent(false)}
            className={`icon-btn ${!gradientToTransparent ? 'active' : ''}`}
            style={{ flex: 1, justifyContent: 'center', fontSize: 10.5 }}
          >
            Cor 1 → Cor 2
          </button>
        </div>
      </div>

      {/* Live Gradient Preview Swatch */}
      <div
        style={{
          height: 22,
          borderRadius: 5,
          border: '1px solid #444',
          background: gradientToTransparent
            ? `linear-gradient(to right, ${activeColor}, transparent), repeating-conic-gradient(#444 0% 25%, #2a2a2a 0% 50%) 50% / 10px 10px`
            : `linear-gradient(to right, ${activeColor}, ${secondaryColor})`
        }}
      />

      <div>
        <div className="prop-label">
          <span>Opacidade</span>
          <OpacityValue label="Opacidade" min={5} value={brushOpacity} commit={setBrushOpacity}/>
        </div>
        <input
          type="range"
          min={5}
          max={100}
          value={Math.round(brushOpacity * 100)}
          onChange={(e) => setBrushOpacity(Number(e.target.value) / 100)}
          onPointerUp={(e) => (e.currentTarget as HTMLInputElement).blur()}
          className="harmony-slider"
        />
      </div>

      <div style={{ fontSize: 10.5, color: '#8b92a1', lineHeight: 1.45 }}>
        Arraste no canvas para aplicar o degradê (Shift trava em 45°). Respeita Seleção Ativa e Alpha Lock!
      </div>
    </div>
  );
}
