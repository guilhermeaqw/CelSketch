import { OpacityValue } from '../OpacityValue';
import { tipAt, tipPosition } from '../../utils/brushSize';
import { PropertyOptions } from './PropertyOptions';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { BrushPresetId } from '../../types/harmony';
import { CurveOpenButton, PressureCurve } from '../PressureCurve';
import { brushLabel, BrushStrokeThumbnail } from './BrushGalleryTab';

export function EraserControls() {
  const { usePressure, eraserSize, eraserMinSize, eraserOpacity, eraserPreset } = useHarmonyStore(useShallow(s => ({
    usePressure: s.usePressure,
    eraserSize: s.eraserSize,
    eraserMinSize: s.eraserMinSize,
    eraserOpacity: s.eraserOpacity,
    eraserPreset: s.eraserPreset
  })));
  const {
    setUsePressure,
    setEraserSize,
    setEraserMinSize,
    setEraserOpacity,
    setEraserPreset
  } = useHarmonyStore.getState();

  return (
    <div className="prop-group">
      <div className="eraser-heading" style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-main)', marginBottom: 8 }}>
        Borracha Independente (E)
      </div>

      <div className="pressure-preview">
        <div className="active-brush-sample" role="img" aria-label="Prévia da borracha">
          <BrushStrokeThumbnail preset={eraserPreset} tool="eraser"
            size={Math.min(30, eraserSize)} minRatio={usePressure ? eraserMinSize / 100 : 1}
            opacity={eraserOpacity} pressureEnabled={usePressure} />
        </div>
        <CurveOpenButton key={eraserPreset} preset={eraserPreset} erase />
      </div>
      <PropertyOptions title="Ponta da borracha">
      <div className="prop-label eraser-heading">
        <span>Ponta da Borracha</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 10 }}>
        {(
          [
            { id: 'sai_pen', label: 'Dura' },
            { id: 'sai_airbrush', label: 'Suave' },
            { id: 'csp_line', label: 'Line' },
            { id: 'csp_sketch', label: 'Sketch' },
            { id: 'sai_binary', label: 'Binária' }
          ] as { id: BrushPresetId; label: string }[]
        ).map((ep) => (
          <button
            key={ep.id}
            onClick={() => setEraserPreset(ep.id)}
            className={`icon-btn ${eraserPreset === ep.id ? 'active' : ''}`}
            style={{ fontSize: 10.5, padding: '2px 7px' }}
          >
            {ep.label}
          </button>
        ))}
      </div>

      </PropertyOptions>
      <div className="prop-label">
        <span>Tamanho da Borracha</span>
        <span>{eraserSize} px</span>
      </div>
      <TipSlider size={eraserSize} change={setEraserSize} />

      <div className="prop-label" style={{ marginTop: 8 }}>
        <span>Opacidade</span>
        <OpacityValue label="Opacidade" min={5} value={eraserOpacity} commit={setEraserOpacity}/>
      </div>
      <input
        type="range"
        min={5}
        max={100}
        value={Math.round(eraserOpacity * 100)}
        onChange={(e) => setEraserOpacity(Number(e.target.value) / 100)}
        onPointerUp={(e) => (e.currentTarget as HTMLInputElement).blur()}
        className="harmony-slider"
      />

      <PropertyOptions title="Pressão da caneta">
      <div className="prop-label" style={{ marginTop: 8 }}>
        <span>Tamanho Mínimo (Pressão)</span>
        <span>{eraserMinSize}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={eraserMinSize}
        onChange={(e) => setEraserMinSize(Number(e.target.value))}
        onPointerUp={(e) => (e.currentTarget as HTMLInputElement).blur()}
        className="harmony-slider"
      />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
        <span style={{ fontSize: 11, color: '#bbb' }}>Pressão da Caneta</span>
        <input
          type="checkbox"
          checked={usePressure}
          onChange={(e) => {
            setUsePressure(e.target.checked);
            e.currentTarget.blur();
          }}
        />
      </div>
      {usePressure && <PressureCurve key={eraserPreset} preset={eraserPreset} erase/>}
      </PropertyOptions>
    </div>
  );
}

export function DrawingControls({ onOpen }: { onOpen: () => void }) {
  const {
    activeTool,
    activeBrushPreset,
    activeColor,
    brushSize,
    brushMinSize,
    usePressure,
    brushOpacity,
    shapeFilled,
    polygonSides
  } = useHarmonyStore(useShallow(s => ({
    activeTool: s.activeTool,
    activeBrushPreset: s.activeBrushPreset,
    activeColor: s.activeColor,
    brushSize: s.brushSize,
    brushMinSize: s.brushMinSize,
    usePressure: s.usePressure,
    brushOpacity: s.brushOpacity,
    shapeFilled: s.shapeFilled,
    polygonSides: s.polygonSides
  })));
  const {
    setBrushSize,
    setBrushMinSize,
    setUsePressure,
    setBrushOpacity,
    setShapeFilled,
    setPolygonSides
  } = useHarmonyStore.getState();
  const rgb = parseInt(activeColor.slice(1), 16);
  const lightInk = 0.299 * (rgb >> 16) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255) > 140;

  return (
    <div className="prop-group">
      {activeTool === 'brush' || activeTool === 'pencil' ? (
        <div className="pressure-preview">
          <button className="active-brush-sample" data-light-ink={lightInk} title="Escolher pincel" onClick={onOpen}>
            <BrushStrokeThumbnail preset={activeBrushPreset} tool={activeTool} color={activeColor}
              size={Math.min(30, brushSize)} minRatio={usePressure ? brushMinSize / 100 : 1}
              opacity={brushOpacity} pressureEnabled={usePressure} />
            <strong>{brushLabel(activeBrushPreset)}</strong>
          </button>
          <CurveOpenButton key={activeBrushPreset} preset={activeBrushPreset} />
        </div>
      ) : (
      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-main)', marginBottom: 8, textTransform: 'uppercase' }}>
        {activeTool === 'curve' ? 'Curva Bézier' : activeTool === 'line'
              ? 'Linha (Shift = 45°)'
              : activeTool === 'rectangle'
                ? 'Retângulo (Shift = Quadrado)'
                : activeTool === 'ellipse'
                  ? 'Elipse (Shift = Círculo)'
                  : activeTool === 'polygon'
                    ? 'Polígono Regular'
                    : activeTool === 'star'
                      ? 'Estrela'
                      : activeTool === 'arrow'
                        ? 'Seta (Shift = 45°)'
                        : activeTool}
      </div>
      )}

      <div className="prop-label">
        <span>Tamanho</span>
        <span>{brushSize} px</span>
      </div>
      <TipSlider size={brushSize} change={setBrushSize} />

      <div className="prop-label" style={{ marginTop: 8 }}>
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

      {(activeTool === 'brush' || activeTool === 'pencil') && (
        <details className="brush-pressure"><summary>Pressão da caneta</summary>
          <div className="prop-label" style={{ marginTop: 8 }}>
            <span>Tamanho Mínimo (Pressão)</span>
            <span>{brushMinSize}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={brushMinSize}
            onChange={(e) => setBrushMinSize(Number(e.target.value))}
            onPointerUp={(e) => (e.currentTarget as HTMLInputElement).blur()}
            className="harmony-slider"
          />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
            <span style={{ fontSize: 11, color: '#bbb' }}>Pressão da Caneta</span>
            <input
              type="checkbox"
              checked={usePressure}
              onChange={(e) => {
                setUsePressure(e.target.checked);
                e.currentTarget.blur();
              }}
            />
          </div>
          {usePressure && <PressureCurve key={activeBrushPreset} preset={activeBrushPreset}/>}
        </details>
      )}

      {(activeTool === 'polygon' || activeTool === 'star') && (
        <div style={{ marginTop: 10 }}>
          <div className="prop-label">
            <span>{activeTool === 'star' ? 'Pontas da Estrela' : 'Lados do Polígono'}</span>
            <span>{polygonSides}</span>
          </div>
          <input
            type="range"
            min={activeTool === 'star' ? 4 : 3}
            max={12}
            value={Math.max(activeTool === 'star' ? 4 : 3, Math.min(12, polygonSides))}
            onChange={(e) => setPolygonSides(Number(e.target.value))}
            onPointerUp={(e) => (e.currentTarget as HTMLInputElement).blur()}
            className="harmony-slider"
          />
          <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
            {(activeTool === 'star' ? [4, 5, 6, 8] : [3, 5, 6, 8]).map((n) => (
              <button
                key={n}
                onClick={() => setPolygonSides(n)}
                className={`icon-btn ${polygonSides === n ? 'active' : ''}`}
                style={{ flex: 1, justifyContent: 'center', fontSize: 10.5, height: 22 }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      )}

      {(activeTool === 'rectangle' ||
        activeTool === 'ellipse' ||
        activeTool === 'polygon' ||
        activeTool === 'star' ||
        activeTool === 'arrow') && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
          <span style={{ fontSize: 11, color: '#bbb' }}>
            {activeTool === 'arrow' ? 'Ponta Preenchida' : 'Preencher Forma'}
          </span>
          <input
            type="checkbox"
            checked={shapeFilled}
            onChange={(e) => setShapeFilled(e.target.checked)}
          />
        </div>
      )}
    </div>
  );
}

function TipSlider({size,change}:{size:number;change:(value:number)=>void}) {
  return <input type="range" min={0} max={1000} step={1} aria-valuetext={size+' px'}
    value={Math.round(1000*tipPosition(size))}
    onChange={e=>change(tipAt(Number(e.target.value)/1000))}
    onKeyDown={e=>{
      if (!['ArrowLeft','ArrowDown','ArrowRight','ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      change(size+(e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:1));
    }}
    onPointerUp={e=>e.currentTarget.blur()} className="harmony-slider"/>;
}
