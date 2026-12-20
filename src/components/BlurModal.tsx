import { useBlurApply } from './useBlurApply';
import { useFilterShortcuts } from './useFilterShortcuts';
import { BlurControls } from './BlurControls';
import React, { useEffect, useState, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Wind, X, Check, RotateCcw, Eye, EyeOff, Lock } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useFilterTarget } from './useFilterTarget';
import { useFilterPanelDrag } from './useFilterPanelDrag';
import {
  applyBlurToCanvas,
  type BlurMode,
  DEFAULT_BLUR_SETTINGS,
  isNoopBlur,
  type MotionDirection,
  type RadialStyle
} from '../utils/blurUtils';

export const BlurModal: React.FC = () => {
  const {
    blurModalOpen,
    setBlurModalOpen,
    setBlurPreview,
    applyLayerBlur
  } = useHarmonyStore(
    useShallow((s) => ({
      blurModalOpen: s.blurModalOpen,
      setBlurModalOpen: s.setBlurModalOpen,
      setBlurPreview: s.setBlurPreview,
      applyLayerBlur: s.applyLayerBlur
    }))
  );

  const [mode, setMode] = useState<BlurMode>(DEFAULT_BLUR_SETTINGS.mode);
  const [radius, setRadius] = useState<number>(DEFAULT_BLUR_SETTINGS.radius);
  const [angle, setAngle] = useState<number>(DEFAULT_BLUR_SETTINGS.angle);
  const [direction, setDirection] = useState<MotionDirection>(DEFAULT_BLUR_SETTINGS.direction);
  const [radialStyle, setRadialStyle] = useState<RadialStyle>(DEFAULT_BLUR_SETTINGS.radialStyle);
  const [centerX, setCenterX] = useState<number>(DEFAULT_BLUR_SETTINGS.centerX);
  const [centerY, setCenterY] = useState<number>(DEFAULT_BLUR_SETTINGS.centerY);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [allFrames, setAllFrames] = useState(false);
  const { pos, panelRef, handleHeaderPointerDown, handleHeaderPointerMove, handleHeaderPointerUp } =
    useFilterPanelDrag(348, 140);

  const { activeLayer, currentFrame, hasSelection, activeSelectionInverted, applySelection } =
    useFilterTarget(allFrames);
  const isBlocked = !activeLayer || activeLayer.locked || activeLayer.type === 'folder' || activeLayer.type === 'camera';
  const job = useBlurApply(blurModalOpen);
  const large = useHarmonyStore(s=>s.canvasWidth*s.canvasHeight > 4_000_000);
  const cfg = { mode, radius, angle, direction, radialStyle, centerX, centerY };
  const isNoop = isNoopBlur(cfg);

  useEffect(() => {
    if (blurModalOpen) {
      setPreviewEnabled(true);
      setAllFrames(false);
    } else {
      setBlurPreview(null);
    }
  }, [blurModalOpen, setBlurPreview]);

  useEffect(() => {
    if (!blurModalOpen) return;
    if (!previewEnabled || isBlocked || isNoop) {
      setBlurPreview(null);
    } else {
      const refresh = () => setBlurPreview({ mode, radius, angle, direction, radialStyle, centerX, centerY, allFrames });
      if (!large) return refresh();
      const timer = setTimeout(refresh,90);
      return () => clearTimeout(timer);
    }
  }, [large, blurModalOpen, mode, radius, angle, direction, radialStyle, centerX, centerY, allFrames, previewEnabled, isBlocked, isNoop, setBlurPreview]);

  const handleClose = useCallback(() => {
    job.cancel();
    setBlurPreview(null);
    setBlurModalOpen(false);
  }, [setBlurPreview, setBlurModalOpen]);

  const handleReset = useCallback(() => {
    setRadius(18);
    setAngle(0);
    setDirection('both');
    setRadialStyle('zoom');
    setCenterX(0.5);
    setCenterY(0.5);
  }, []);

  const handleApply = () => {
    if (job.busy) return;
    if (isBlocked || isNoop) return handleClose();
    if (large || allFrames) return void job.apply(cfg,allFrames,handleClose);
    if (hasSelection) applySelection('blur', (source, output) => applyBlurToCanvas(source, output, cfg));
    else applyLayerBlur(cfg, allFrames);
    handleClose();
  };

  useFilterShortcuts(blurModalOpen, handleClose, handleApply);

  if (!blurModalOpen) return null;

  return (
    <div
      className="studio-dialog"
      ref={panelRef}
      style={{
        position: 'fixed',
        ...(pos ? { left: pos.x, top: pos.y } : { top: 74, right: 300 }),
        width: 340,
        background: '#202227',
        border: '1px solid #484c58',
        borderRadius: 10,
        boxShadow: '0 18px 46px rgba(0,0,0,0.68)',
        zIndex: 9999,
        color: '#e5e7eb',
        fontSize: 12,
        userSelect: 'none',
        overflow: 'hidden'
      }}
    >
      {/* Draggable Header */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          background: '#181a1f',
          borderBottom: '1px solid #323540',
          cursor: 'grab'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600 }}>
          <Wind size={14} color="#38bdf8" />
          <span>Desfoque (Camada / Quadro)</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            onClick={() => setPreviewEnabled((p) => !p)}
            style={{
              background: previewEnabled ? 'rgba(56,189,248,0.18)' : 'transparent',
              border: '1px solid ' + (previewEnabled ? '#38bdf8' : '#3d4048'),
              borderRadius: 5,
              color: previewEnabled ? '#7dd3fc' : '#9ca3af',
              cursor: 'pointer',
              padding: '2px 6px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 10.5
            }}
          >
            {previewEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
            Prévia
          </button>
          <button
            onClick={handleClose}
            title="Fechar (Esc)"
            style={{ background: 'transparent', border: 'none', color: '#9ca3af', cursor: 'pointer', padding: 3, display: 'inline-flex' }}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 11 }}>
        {/* Target scope badge */}
        <div
          style={{
            fontSize: 11,
            color: isBlocked ? '#fca5a5' : '#9ca3af',
            background: isBlocked ? 'rgba(239,68,68,0.12)' : '#17191d',
            border: '1px solid ' + (isBlocked ? 'rgba(239,68,68,0.35)' : '#2d3038'),
            borderRadius: 6,
            padding: '5px 8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {isBlocked && <Lock size={11} />}
            {isBlocked ? 'Selecione uma camada de desenho desbloqueada' : `Camada: ${activeLayer?.name || '—'}`}
          </span>
          {!isBlocked && (
            <span style={{ color: hasSelection ? '#38bdf8' : '#fbbf24', fontWeight: 600, flexShrink: 0 }}>
              {hasSelection ? (activeSelectionInverted ? 'Seleção Inv.' : 'Seleção') : allFrames ? 'Todos Quadros' : `Só Quadro ${currentFrame}`}
            </span>
          )}
        </div>

        <fieldset disabled={job.busy} style={{display:"contents"}}>
        <BlurControls
          mode={mode}
          radius={radius}
          angle={angle}
          direction={direction}
          radialStyle={radialStyle}
          centerX={centerX}
          centerY={centerY}
          setMode={setMode}
          setRadius={setRadius}
          setAngle={setAngle}
          setDirection={setDirection}
          setRadialStyle={setRadialStyle}
          setCenterX={setCenterX}
          setCenterY={setCenterY}
        />

        <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', color: '#d1d5db' }}>
          <input type="checkbox" checked={allFrames} onChange={(e) => setAllFrames(e.target.checked)} />
          <span>Aplicar em todos os quadros desta camada</span>
        </label>

        </fieldset>
        {job.error && <span role="alert">{job.error}</span>}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 }}>
          <button
            onClick={handleReset}
            style={{
              padding: '6px 9px',
              borderRadius: 6,
              border: '1px solid #3c4049',
              background: '#2a2d34',
              color: '#d1d5db',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11.5
            }}
          >
            <RotateCcw size={12} />
            Zerar
          </button>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={handleClose}
              style={{
                padding: '6px 11px',
                borderRadius: 6,
                border: '1px solid #454954',
                background: '#2b2e35',
                color: '#d1d5db',
                cursor: 'pointer'
              }}
            >
              Cancelar
            </button>
            <button
              onClick={handleApply}
              disabled={job.busy || isBlocked || isNoop}
              style={{
                padding: '6px 13px',
                borderRadius: 6,
                border: 'none',
                background: isBlocked || isNoop ? '#374151' : '#0284c7',
                color: isBlocked || isNoop ? '#9ca3af' : '#fff',
                fontWeight: 600,
                cursor: isBlocked || isNoop ? 'default' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5
              }}
            >
              <Check size={14} />
              {job.busy ? 'Aplicando…' : 'Aplicar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
