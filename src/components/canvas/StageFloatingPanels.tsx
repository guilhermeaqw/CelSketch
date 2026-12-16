import type React from 'react';
import type { DrawingLayer } from '../../types/harmony';
import { StageCropDialog, type CropDialogProps } from './StageCropDialog';
import { StageTransformControls, type TransformControlsProps } from './StageTransformControls';
import { getActiveCameraLayer, getInterpolatedCamera } from '../../utils/cameraUtils';

export interface BrushSizeHudState {
  label: string;
  px: number;
  diameter: number;
  x: number;
  y: number;
}

export interface StageFloatingPanelsProps extends TransformControlsProps, CropDialogProps {
  containerHeight: number;
  brushSizeHud: BrushSizeHudState | null;
  cameraViewMode: boolean;
  layers: DrawingLayer[];
  currentFrame: number;
  onExitCameraView: () => void;
  lassoClosed: boolean;
  selectionCount: number;
  onFillSelection: () => void;
  onDeleteSelection: () => void;
  onClearSelection: () => void;
  canvasWidth: number;
  canvasHeight: number;
}

export const StageFloatingPanels: React.FC<StageFloatingPanelsProps> = ({
  containerHeight,
  brushSizeHud,
  transformActive,
  transformQuad,
  transformSubMode,
  transformMenuPos,
  onSetTransformSubMode,
  onCloseTransformMenu,
  onFlipQuadH,
  onFlipQuadV,
  onRotateQuadBy,
  onCommitTransform,
  onCancelTransform,
  cameraViewMode,
  layers,
  currentFrame,
  onExitCameraView,
  lassoClosed,
  selectionCount,
  cropMode,
  onFillSelection,
  onDeleteSelection,
  onClearSelection,
  cropRect,
  onChangeCropRect,
  onApplyCrop,
  onCancelCrop,
  onResetCrop
}) => {
  const activeCameraLayer = cameraViewMode ? getActiveCameraLayer(layers) : null;

  return (
    <>
      {/* Visual Brush Size Feedback HUD (live scaled circle + px badge on resize) */}
      {brushSizeHud && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            inset: 0,
            pointerEvents: 'none',
            zIndex: 75
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: brushSizeHud.x - Math.min(brushSizeHud.diameter, 520) / 2,
              top: brushSizeHud.y - Math.min(brushSizeHud.diameter, 520) / 2,
              width: Math.min(brushSizeHud.diameter, 520),
              height: Math.min(brushSizeHud.diameter, 520),
              borderRadius: '50%',
              border: '1.5px solid rgba(96, 165, 250, 0.95)',
              boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.7), inset 0 0 0 1px rgba(255, 255, 255, 0.35)',
              background: 'rgba(58, 134, 255, 0.08)'
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: brushSizeHud.x,
              top: Math.max(
                18,
                Math.min(containerHeight - 36, brushSizeHud.y + Math.min(brushSizeHud.diameter, 520) / 2 + 12)
              ),
              transform: 'translateX(-50%)',
              background: 'rgba(20, 23, 30, 0.92)',
              border: '1px solid rgba(96, 165, 250, 0.45)',
              borderRadius: 99,
              padding: '3px 10px',
              fontSize: 11.5,
              fontWeight: 600,
              color: '#f3f4f6',
              whiteSpace: 'nowrap',
              boxShadow: '0 6px 18px rgba(0,0,0,0.5)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <span style={{ color: '#9ca3af', fontWeight: 500 }}>{brushSizeHud.label}</span>
            <span style={{ fontFamily: 'monospace', color: '#93c5fd' }}>{brushSizeHud.px} px</span>
          </div>
        </div>
      )}

      <StageTransformControls
        transformActive={transformActive}
        transformQuad={transformQuad}
        transformSubMode={transformSubMode}
        transformMenuPos={transformMenuPos}
        onSetTransformSubMode={onSetTransformSubMode}
        onCloseTransformMenu={onCloseTransformMenu}
        onFlipQuadH={onFlipQuadH}
        onFlipQuadV={onFlipQuadV}
        onRotateQuadBy={onRotateQuadBy}
        onCommitTransform={onCommitTransform}
        onCancelTransform={onCancelTransform}
      />

      {/* Floating 2D Camera View Mode Banner */}
      {activeCameraLayer && (
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(12, 26, 40, 0.94)',
            border: '1px solid #0284c7',
            borderRadius: 6,
            padding: '5px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            boxShadow: '0 6px 20px rgba(0,0,0,0.55)',
            zIndex: 45,
            fontSize: 11.5,
            color: '#e0f2fe'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#38bdf8', boxShadow: '0 0 8px #38bdf8' }} />
            Visão da Câmera 2D
          </span>
          <span style={{ color: '#7dd3fc', fontFamily: 'monospace' }}>
            Zoom {getInterpolatedCamera(activeCameraLayer, currentFrame).zoom.toFixed(2)}x
          </span>
          <button
            className="icon-btn"
            onClick={onExitCameraView}
            style={{
              background: '#0284c7',
              borderColor: '#38bdf8',
              color: '#fff',
              fontSize: 11,
              padding: '2px 8px'
            }}
          >
            Voltar p/ Edição
          </button>
        </div>
      )}

      {/* Floating Selection Action Bar */}
      {lassoClosed && selectionCount > 0 && !cropMode && (
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(34, 34, 34, 0.95)',
            border: '1px solid #4a4a4a',
            borderRadius: 5,
            padding: '4px 8px',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            boxShadow: '0 6px 18px rgba(0,0,0,0.55)',
            zIndex: 40
          }}
        >
          <span style={{ fontSize: 11, color: '#999', marginRight: 4 }}>Seleção ativa:</span>
          <button className="icon-btn active" onClick={onFillSelection} title="Preencher seleção (Alt+Backspace)">
            Preencher
          </button>
          <button
            className="icon-btn"
            onClick={onDeleteSelection}
            style={{ background: '#5c2626', borderColor: '#8c3b3b', color: '#ffdada' }}
            title="Apagar conteúdo da seleção na layer ativa (Delete)"
          >
            Apagar (Del)
          </button>
          <button className="icon-btn" onClick={onClearSelection} title="Desfazer seleção (Ctrl+D)">
            Desselecionar
          </button>
        </div>
      )}

      <StageCropDialog
        cropMode={cropMode}
        cropRect={cropRect}
        onChangeCropRect={onChangeCropRect}
        onApplyCrop={onApplyCrop}
        onCancelCrop={onCancelCrop}
        onResetCrop={onResetCrop}
      />
    </>
  );
};
