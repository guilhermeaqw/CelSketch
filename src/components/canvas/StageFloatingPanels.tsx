import { SelectionBar, type SelectionActions } from './SelectionBar';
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

export interface StageFloatingPanelsProps extends TransformControlsProps, CropDialogProps, SelectionActions {
  containerHeight: number;
  brushSizeHud: BrushSizeHudState | null;
  cameraViewMode: boolean;
  layers: DrawingLayer[];
  currentFrame: number;
  onExitCameraView: () => void;
  lassoClosed: boolean;
  selectionCount: number;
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
              border: '1.5px solid var(--signal)',
              boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.7), inset 0 0 0 1px rgba(255, 255, 255, 0.35)',
              background: 'color-mix(in srgb,var(--signal) 8%,transparent)'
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
              background: 'var(--bg-panel)',
              border: '1px solid var(--studio-line)',
              borderRadius: 99,
              padding: '3px 10px',
              fontSize: 11.5,
              fontWeight: 600,
              color: 'var(--text-main)',
              whiteSpace: 'nowrap',
              boxShadow: '0 6px 18px rgba(0,0,0,0.5)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{brushSizeHud.label}</span>
            <span style={{ fontFamily: 'monospace', color: 'var(--signal)' }}>{brushSizeHud.px} px</span>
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
      {activeCameraLayer && !transformActive && (
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'var(--bg-panel)',
            border: '1px solid var(--studio-line)',
            borderRadius: 6,
            padding: '5px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            boxShadow: '0 6px 20px rgba(0,0,0,0.55)',
            zIndex: 45,
            fontSize: 11.5,
            color: 'var(--text-main)'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--signal)', boxShadow: '0 0 8px var(--signal)' }} />
            Visão da Câmera 2D
          </span>
          <span style={{ color: 'var(--text-main)', fontFamily: 'monospace' }}>
            Zoom {getInterpolatedCamera(activeCameraLayer, currentFrame).zoom.toFixed(2)}x
          </span>
          <button
            className="icon-btn"
            onClick={onExitCameraView}
            style={{
              background: 'var(--studio-selected)',
              borderColor: 'var(--signal)',
              color: 'var(--text-main)',
              fontSize: 11,
              padding: '2px 8px'
            }}
          >
            Voltar à edição
          </button>
        </div>
      )}

      {lassoClosed && selectionCount > 0 && !cropMode && !transformActive && (
        <SelectionBar
          belowCamera={!!activeCameraLayer}
          onFillSelection={onFillSelection}
          onDeleteSelection={onDeleteSelection}
          onClearSelection={onClearSelection}
        />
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
