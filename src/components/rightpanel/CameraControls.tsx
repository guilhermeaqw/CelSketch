import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer, KeyframeEasing } from '../../types/harmony';
import { CameraInput } from './CameraInput';
import { Video, Eye, EyeOff, RotateCcw, Trash2, Grid } from 'lucide-react';
import { getInterpolatedCamera } from '../../utils/cameraUtils';
import { CameraEffects, type EffectPickerState } from './CameraEffects';
import './CameraControls.css';

export function CameraControls({ activeLayerObj, ...picker }: EffectPickerState & { activeLayerObj: DrawingLayer }) {
  const { currentFrame, cameraViewMode, cameraGuides } = useHarmonyStore(useShallow(s => ({
    currentFrame: s.isPlaying ? 1 : s.currentFrame,
    cameraViewMode: s.cameraViewMode,
    cameraGuides: s.cameraGuides
  })));
  const {
    toggleCameraViewMode,
    toggleCameraGuides,
    setCameraKeyframe,
    deleteCameraKeyframe
  } = useHarmonyStore.getState();
  // Edit keyframes without procedural effect offsets.
  const activeCamera = getInterpolatedCamera(activeLayerObj, currentFrame, false);

  return (
    <div className="prop-group" data-camera-locked={activeLayerObj.locked} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#38bdf8' }}>
          <Video size={14} />
          <span>Câmera 2D ({activeLayerObj.name})</span>
        </div>
        <span
          style={{
            fontSize: 10,
            padding: '2px 6px',
            borderRadius: 4,
            background: activeCamera.hasKeyframeAtFrame ? 'rgba(56,189,248,0.2)' : '#252525',
            border: `1px solid ${activeCamera.hasKeyframeAtFrame ? '#38bdf8' : '#3d3d3d'}`,
            color: activeCamera.hasKeyframeAtFrame ? '#7dd3fc' : '#9ca3af',
            fontWeight: 600
          }}
        >
          {activeCamera.hasKeyframeAtFrame ? `◆ Key Q${currentFrame}` : `Interp. Q${currentFrame}`}
        </span>
      </div>

      {activeLayerObj.locked && <span role="status">Camada da câmera bloqueada</span>}

      {/* Camera View + Safe Guides */}
      <div style={{ display: 'flex', gap: 5 }}>
        <button
          onClick={toggleCameraViewMode}
          className={`icon-btn ${cameraViewMode ? 'active' : ''}`}
          style={{
            flex: 1,
            justifyContent: 'center',
            gap: 5,
            background: cameraViewMode ? '#0284c7' : '#262930',
            borderColor: cameraViewMode ? '#38bdf8' : '#3d4048',
            color: cameraViewMode ? '#fff' : '#d1d5db'
          }}
          title="Ver exatamente o enquadramento que sairá na exportação"
        >
          {cameraViewMode ? <Eye size={13} /> : <EyeOff size={13} />}
          <span>{cameraViewMode ? 'Sair da Câmera' : 'Ver pela Câmera'}</span>
        </button>
        <button
          onClick={toggleCameraGuides}
          className={`icon-btn ${cameraGuides ? 'active' : ''}`}
          style={{ gap: 4, padding: '4px 8px' }}
          title="Regra dos Terços + Margens Safe"
        >
          <Grid size={12} />
          <span>Guias</span>
        </button>
      </div>

      {/* Keyframe quick actions */}
      <div style={{ display: 'flex', gap: 5 }}>
        <button
          className="icon-btn active"
          style={{ flex: 1, justifyContent: 'center', fontSize: 11 }}
          disabled={activeLayerObj.locked}
          onClick={() => setCameraKeyframe(activeLayerObj.id, currentFrame, {})}
          title="Fixar Keyframe da Câmera no quadro atual"
        >
          ◆ + Keyframe
        </button>
        <button
          className="icon-btn"
          disabled={activeLayerObj.locked || !activeCamera.hasKeyframeAtFrame}
          style={{ opacity: activeCamera.hasKeyframeAtFrame ? undefined : 0.45, padding: '4px 8px' }}
          onClick={() => deleteCameraKeyframe(activeLayerObj.id, currentFrame)}
          title="Remover Keyframe do quadro atual"
        >
          <Trash2 size={12} />
        </button>
        <button
          className="icon-btn"
          disabled={activeLayerObj.locked}
          style={{ padding: '4px 8px' }}
          onClick={() =>
            setCameraKeyframe(activeLayerObj.id, currentFrame, { x: 0, y: 0, zoom: 1, rotation: 0 })
          }
          title="Resetar Câmera para o centro (1.0x, 0°)"
        >
          <RotateCcw size={12} />
        </button>
      </div>

      {/* Zoom */}
      <div>
        <div className="prop-label">
          <span>Zoom</span>
          <span style={{ fontFamily: 'monospace', color: '#7dd3fc' }}>{activeCamera.zoom.toFixed(2)}x</span>
        </div>
        <CameraInput
          key={`${activeLayerObj.id}:${currentFrame}:zoom`}
          disabled={activeLayerObj.locked}
          aria-label="Zoom da câmera"
          aria-valuetext={`${activeCamera.zoom.toFixed(2)} vezes`}
          type="range"
          min={25}
          max={500}
          step={1}
          value={Math.round(activeCamera.zoom * 100)}
          onEdit={(value, pushUndo) => setCameraKeyframe(activeLayerObj.id, currentFrame, { zoom: value / 100 }, pushUndo)}
          className="harmony-slider"
        />
      </div>

      {/* Position X / Y */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: '#bbb' }}>
          <span>Posição X (px)</span>
          <CameraInput
            key={`${activeLayerObj.id}:${currentFrame}:x`}
            disabled={activeLayerObj.locked}
            aria-label="Posição X da câmera (px)"
            type="number"
            value={Math.round(activeCamera.x)}
            onEdit={(value, pushUndo) => setCameraKeyframe(activeLayerObj.id, currentFrame, { x: value }, pushUndo)}
            className="harmony-input"
            style={{ width: '100%', height: 24, fontSize: 11 }}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: '#bbb' }}>
          <span>Posição Y (px)</span>
          <CameraInput
            key={`${activeLayerObj.id}:${currentFrame}:y`}
            disabled={activeLayerObj.locked}
            aria-label="Posição Y da câmera (px)"
            type="number"
            value={Math.round(activeCamera.y)}
            onEdit={(value, pushUndo) => setCameraKeyframe(activeLayerObj.id, currentFrame, { y: value }, pushUndo)}
            className="harmony-input"
            style={{ width: '100%', height: 24, fontSize: 11 }}
          />
        </label>
      </div>

      {/* Rotation */}
      <div>
        <div className="prop-label">
          <span>Rotação</span>
          <span style={{ fontFamily: 'monospace', color: '#7dd3fc' }}>{Math.round(activeCamera.rotation)}°</span>
        </div>
        <CameraInput
          key={`${activeLayerObj.id}:${currentFrame}:rotation`}
          disabled={activeLayerObj.locked}
          aria-label="Rotação da câmera"
          aria-valuetext={`${Math.round(activeCamera.rotation)} graus`}
          type="range"
          min={-180}
          max={180}
          step={1}
          value={Math.round(activeCamera.rotation)}
          onEdit={(value, pushUndo) => setCameraKeyframe(activeLayerObj.id, currentFrame, { rotation: value }, pushUndo)}
          className="harmony-slider"
        />
      </div>

      {/* Interpolation / Easing */}
      <div>
        <div className="prop-label" style={{ marginBottom: 4 }}>
          <span>Curva de Movimento (Easing)</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
          {(
            [
              ['ease-in-out', 'Suave'],
              ['linear', 'Linear'],
              ['ease-in', 'Acelerar'],
              ['ease-out', 'Frear'],
              ['hold', 'Corte']
            ] as [KeyframeEasing, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              disabled={activeLayerObj.locked}
              onClick={() => setCameraKeyframe(activeLayerObj.id, currentFrame, { easing: id })}
              className={`icon-btn ${activeCamera.easing === id ? 'active' : ''}`}
              style={{ justifyContent: 'center', fontSize: 10.5, padding: '4px 4px' }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <CameraEffects activeLayerObj={activeLayerObj} currentFrame={currentFrame} {...picker} />

      <div style={{ fontSize: 10.5, color: '#8b92a1', lineHeight: 1.45 }}>
        Dica: arraste direto no canvas para mover a câmera, puxe os cantos para dar Zoom e a bolinha do topo para girar (Shift trava eixo/15°). Tudo já sai automaticamente na exportação!
      </div>
    </div>
  );
}
