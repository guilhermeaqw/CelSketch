import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer } from '../../types/harmony';
import { CameraInput } from './CameraInput';
import type { Dispatch, SetStateAction } from 'react';
import { Plus, Eye, EyeOff, Trash2, Sparkles } from 'lucide-react';
import { CAMERA_EFFECT_PRESETS } from '../../utils/cameraUtils';

export interface EffectPickerState {
  showEffectPicker: boolean;
  setShowEffectPicker: Dispatch<SetStateAction<boolean>>;
}

type CameraEffectsProps = EffectPickerState & { activeLayerObj: DrawingLayer; currentFrame: number };

export function CameraEffects({
  activeLayerObj, currentFrame, showEffectPicker, setShowEffectPicker
}: CameraEffectsProps) {
  const {
    addCameraEffect,
    updateCameraEffect,
    removeCameraEffect,
    toggleCameraEffect
  } = useHarmonyStore.getState();

  return (
    <div
      style={{
        marginTop: 4,
        padding: 9,
        borderRadius: 8,
        background: '#1a1d23',
        border: '1px solid #323642',
        display: 'flex',
        flexDirection: 'column',
        gap: 8
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: '#fbbf24' }}>
          <Sparkles size={13} />
          <span>Efeitos de Câmera</span>
        </div>
        <button
          className={`icon-btn ${showEffectPicker ? 'active' : ''}`}
          onClick={() => setShowEffectPicker((v) => !v)}
          style={{
            padding: '3px 8px',
            fontSize: 10.5,
            fontWeight: 600,
            gap: 4,
            background: showEffectPicker ? '#2563eb' : 'rgba(245, 158, 11, 0.16)',
            borderColor: showEffectPicker ? '#3b82f6' : '#d97706',
            color: showEffectPicker ? '#fff' : '#fde68a'
          }}
        >
          <Plus size={11} />
          <span>{showEffectPicker ? 'Fechar' : 'Efeitos'}</span>
        </button>
      </div>

      {/* Preset Catalog Grid */}
      {showEffectPicker && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            padding: 6,
            borderRadius: 6,
            background: '#13151a',
            border: '1px solid #2b2f3a'
          }}
        >
          <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 2 }}>
            {activeLayerObj.locked
              ? 'Desbloqueie a camada da câmera para adicionar efeitos.'
              : `Clique para adicionar a partir do Q${currentFrame} (não-destrutivo):`}
          </div>
          {CAMERA_EFFECT_PRESETS.map((preset) => (
            <button
              key={preset.type}
              disabled={activeLayerObj.locked}
              onClick={() => {
                addCameraEffect(activeLayerObj.id, preset.type, currentFrame);
                setShowEffectPicker(false);
              }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 2,
                padding: '6px 8px',
                borderRadius: 5,
                background: '#1d2028',
                border: '1px solid #2e3340',
                cursor: activeLayerObj.locked ? 'not-allowed' : 'pointer',
                textAlign: 'left',
                width: '100%'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: preset.color,
                    flexShrink: 0
                  }}
                />
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#f3f4f6' }}>{preset.label}</span>
              </div>
              <span style={{ fontSize: 10, color: '#9ca3af', paddingLeft: 14 }}>{preset.shortDesc}</span>
            </button>
          ))}
        </div>
      )}

      {/* Active Effects Stack */}
      {(!activeLayerObj.cameraEffects || activeLayerObj.cameraEffects.length === 0) ? (
        <div style={{ fontSize: 10.5, color: '#7c8290', lineHeight: 1.4 }}>
          Nenhum efeito ativo. {!activeLayerObj.locked && <>Clique em <strong>+ Efeitos</strong> para adicionar Shake de Impacto, Vento Leve, Câmera na Mão, Terremoto, Zoom de Impacto, Pulso ou Flutuar!</>}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {activeLayerObj.cameraEffects.map((fx) => {
            const meta = CAMERA_EFFECT_PRESETS.find((p) => p.type === fx.type);
            const accent = meta?.color || '#38bdf8';
            return (
              <div
                key={fx.id}
                style={{
                  padding: 7,
                  borderRadius: 6,
                  background: fx.enabled ? '#222630' : '#181a20',
                  border: `1px solid ${fx.enabled ? '#393f4f' : '#282b33'}`,
                  opacity: fx.enabled ? 1 : 0.6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: accent, flexShrink: 0 }} />
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#f3f4f6',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {fx.name}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                    <span style={{ fontSize: 9.5, color: '#9ca3af', fontFamily: 'monospace' }}>
                      {fx.wholeScene ? 'Cena toda' : `Q${fx.startFrame}→${fx.startFrame + fx.duration}`}
                    </span>
                    <button
                      className="icon-btn"
                      disabled={activeLayerObj.locked}
                      onClick={() => toggleCameraEffect(activeLayerObj.id, fx.id)}
                      title={fx.enabled ? 'Desativar efeito' : 'Ativar efeito'}
                      style={{ padding: '2px 4px', height: 20 }}
                    >
                      {fx.enabled ? <Eye size={11} /> : <EyeOff size={11} />}
                    </button>
                    <button
                      className="icon-btn"
                      disabled={activeLayerObj.locked}
                      onClick={() => removeCameraEffect(activeLayerObj.id, fx.id)}
                      title="Remover efeito"
                      style={{ padding: '2px 4px', height: 20, color: '#fca5a5' }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                {/* Intensity */}
                <div>
                  <div className="prop-label" style={{ fontSize: 10 }}>
                    <span>Intensidade</span>
                    <span>{Math.round(fx.intensity)}%</span>
                  </div>
                  <CameraInput
                    key={`${activeLayerObj.id}:${currentFrame}:intensity`}
                    disabled={activeLayerObj.locked}
                    aria-label={`Intensidade · ${fx.name}`}
                    aria-valuetext={`${Math.round(fx.intensity)} por cento`}
                    type="range"
                    min={1}
                    max={100}
                    value={Math.round(fx.intensity)}
                    onEdit={(value, pushUndo) => updateCameraEffect(activeLayerObj.id, fx.id, { intensity: value }, pushUndo)}
                    className="harmony-slider"
                  />
                </div>

                {/* Speed */}
                <div>
                  <div className="prop-label" style={{ fontSize: 10 }}>
                    <span>Velocidade</span>
                    <span>{fx.speed.toFixed(2)}x</span>
                  </div>
                  <CameraInput
                    key={`${activeLayerObj.id}:${currentFrame}:speed`}
                    disabled={activeLayerObj.locked}
                    aria-label={`Velocidade · ${fx.name}`}
                    aria-valuetext={`${fx.speed.toFixed(2)} vezes`}
                    type="range"
                    min={25}
                    max={300}
                    step={5}
                    value={Math.round(fx.speed * 100)}
                    onEdit={(value, pushUndo) => updateCameraEffect(activeLayerObj.id, fx.id, { speed: value / 100 }, pushUndo)}
                    className="harmony-slider"
                  />
                </div>

                {/* Whole Scene vs Frame Range */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 10.5 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: activeLayerObj.locked ? 'not-allowed' : 'pointer', color: '#d1d5db' }}>
                    <input
                      type="checkbox"
                      disabled={activeLayerObj.locked}
                      checked={Boolean(fx.wholeScene)}
                      onChange={(e) =>
                        updateCameraEffect(activeLayerObj.id, fx.id, { wholeScene: e.target.checked }, true)
                      }
                    />
                    <span>Cena toda</span>
                  </label>
                  {!fx.wholeScene && (
                    <button
                      disabled={activeLayerObj.locked}
                      className="icon-btn"
                      onClick={() =>
                        updateCameraEffect(activeLayerObj.id, fx.id, { startFrame: currentFrame }, true)
                      }
                      style={{ fontSize: 9.5, padding: '1px 6px', height: 19 }}
                      title="Mover início deste efeito para o quadro atual"
                    >
                      Iniciar no Q{currentFrame}
                    </button>
                  )}
                </div>

                {!fx.wholeScene && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 10, color: '#9ca3af' }}>
                      <span>Início (Q)</span>
                      <CameraInput
                        key={`${activeLayerObj.id}:${currentFrame}:startFrame`}
                        disabled={activeLayerObj.locked}
                        aria-label={`Início (quadro) · ${fx.name}`}
                        type="number"
                        min={1}
                        value={fx.startFrame}
                        onEdit={(value, pushUndo) => updateCameraEffect(activeLayerObj.id, fx.id, { startFrame: value }, pushUndo)}
                        className="harmony-input"
                        style={{ width: '100%', height: 22, fontSize: 10.5 }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 10, color: '#9ca3af' }}>
                      <span>Duração (Q)</span>
                      <CameraInput
                        key={`${activeLayerObj.id}:${currentFrame}:duration`}
                        disabled={activeLayerObj.locked}
                        aria-label={`Duração (quadros) · ${fx.name}`}
                        type="number"
                        min={1}
                        max={500}
                        value={fx.duration}
                        onEdit={(value, pushUndo) => updateCameraEffect(activeLayerObj.id, fx.id, { duration: value }, pushUndo)}
                        className="harmony-input"
                        style={{ width: '100%', height: 22, fontSize: 10.5 }}
                      />
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
