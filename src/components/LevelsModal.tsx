import { useLevelsApply } from './useLevelsApply';
import { LevelsControls } from './LevelsControls';
import { useFilterShortcuts } from './useFilterShortcuts';
import React, { useEffect, useState, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { SlidersHorizontal, X, Check, RotateCcw, Eye, EyeOff, Lock } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useFilterTarget } from './useFilterTarget';
import { useFilterPanelDrag } from './useFilterPanelDrag';
import { DEFAULT_LEVELS, isNoopLevels } from '../utils/levelsUtils';

export const LevelsModal: React.FC = () => {
  const {
    levelsModalOpen, contrastOnly,
    setLevelsModalOpen,
    setLevelsPreview,
    applyLayerLevels
  } = useHarmonyStore(
    useShallow((s) => ({
      levelsModalOpen: s.levelsModalOpen,
      contrastOnly: s.levelsMode === 'contrast',
      setLevelsModalOpen: s.setLevelsModalOpen,
      setLevelsPreview: s.setLevelsPreview,
      applyLayerLevels: s.applyLayerLevels
    }))
  );

  const [blackPoint, setBlackPoint] = useState(DEFAULT_LEVELS.blackPoint);
  const [gamma, setGamma] = useState(DEFAULT_LEVELS.gamma);
  const [whitePoint, setWhitePoint] = useState(DEFAULT_LEVELS.whitePoint);
  const [brightness, setBrightness] = useState(DEFAULT_LEVELS.brightness);
  const [contrast, setContrast] = useState(DEFAULT_LEVELS.contrast);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [allFrames, setAllFrames] = useState(false);
  const { pos, panelRef, handleHeaderPointerDown, handleHeaderPointerMove, handleHeaderPointerUp } =
    useFilterPanelDrag(332, 120);

  const { activeLayer, currentFrame, hasSelection, activeSelectionInverted } =
    useFilterTarget(allFrames);
  const { apply, cancel, busy, error } = useLevelsApply(levelsModalOpen);
  const isBlocked = !activeLayer || activeLayer.locked || activeLayer.type === 'folder' || activeLayer.type === 'camera';
  const adj = { blackPoint, gamma, whitePoint, brightness, contrast };
  const isNoop = isNoopLevels(adj);

  useEffect(() => {
    if (levelsModalOpen) {
      setBlackPoint(0);
      setGamma(1);
      setWhitePoint(255);
      setBrightness(0);
      setContrast(0);
      setPreviewEnabled(true);
      setAllFrames(false);
    } else {
      setLevelsPreview(null);
    }
  }, [levelsModalOpen, contrastOnly, setLevelsPreview]);

  useEffect(() => {
    if (!levelsModalOpen) return;
    if (!previewEnabled || isBlocked || isNoop) {
      setLevelsPreview(null);
    } else {
      setLevelsPreview({ blackPoint, gamma, whitePoint, brightness, contrast, allFrames });
    }
  }, [levelsModalOpen, blackPoint, gamma, whitePoint, brightness, contrast, allFrames, previewEnabled, isBlocked, isNoop, setLevelsPreview]);

  const handleClose = useCallback(() => {
    cancel();
    setLevelsPreview(null);
    setLevelsModalOpen(false);
  }, [cancel, setLevelsPreview, setLevelsModalOpen]);

  const handleReset = useCallback(() => {
    setBlackPoint(0);
    setGamma(1);
    setWhitePoint(255);
    setBrightness(0);
    setContrast(0);
  }, []);

  const handleApply = useCallback(() => {
    if (busy) return;
    if (isBlocked || isNoop) {
      handleClose();
      return;
    }

    if (hasSelection) {
      void apply({ blackPoint, gamma, whitePoint, brightness, contrast }, handleClose);
      return;
    } else {
      applyLayerLevels({ blackPoint, gamma, whitePoint, brightness, contrast }, allFrames);
    }
    handleClose();
  }, [
    isBlocked,
    isNoop,
    hasSelection,
    apply, busy,
    blackPoint,
    gamma,
    whitePoint,
    brightness,
    contrast,
    allFrames,
    applyLayerLevels,
    handleClose
  ]);

  useFilterShortcuts(levelsModalOpen, handleClose, handleApply);

  if (!levelsModalOpen) return null;

  return (
    <div
      className="studio-dialog"
      ref={panelRef}
      style={{
        position: 'fixed',
        ...(pos ? { left: pos.x, top: pos.y } : { top: 74, right: 300 }),
        width: 324,
        background: '#222428',
        border: '1px solid #484c56',
        borderRadius: 10,
        boxShadow: '0 16px 42px rgba(0,0,0,0.65)',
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
          background: '#1b1d21',
          borderBottom: '1px solid #353840',
          cursor: 'grab'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600 }}>
          <SlidersHorizontal size={14} color="#f59e0b" />
          <span>{contrastOnly ? 'Contraste' : 'Níveis / Brilho e contraste'}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            onClick={() => setPreviewEnabled((p) => !p)}
            style={{
              background: previewEnabled ? 'rgba(96,165,250,0.18)' : 'transparent',
              border: '1px solid ' + (previewEnabled ? '#3b82f6' : '#3d4048'),
              borderRadius: 5,
              color: previewEnabled ? '#93c5fd' : '#9ca3af',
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
      <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div
          style={{
            fontSize: 11,
            color: isBlocked ? '#fca5a5' : '#9ca3af',
            background: isBlocked ? 'rgba(239,68,68,0.12)' : '#1a1c20',
            border: '1px solid ' + (isBlocked ? 'rgba(239,68,68,0.35)' : '#2e3138'),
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
            <span style={{ color: hasSelection ? '#60a5fa' : '#a1a1aa', fontWeight: 600, flexShrink: 0 }}>
              {hasSelection ? (activeSelectionInverted ? 'Seleção Inv.' : 'Seleção') : allFrames ? 'Todos Quadros' : `Q${currentFrame}`}
            </span>
          )}
        </div>

        <fieldset disabled={busy} style={{display:"contents"}}>
        <LevelsControls contrastOnly={contrastOnly}
          blackPoint={blackPoint}
          gamma={gamma}
          whitePoint={whitePoint}
          brightness={brightness}
          contrast={contrast}
          setBlackPoint={setBlackPoint}
          setGamma={setGamma}
          setWhitePoint={setWhitePoint}
          setBrightness={setBrightness}
          setContrast={setContrast}
        />

        <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', color: '#d1d5db' }}>
          <input type="checkbox" checked={allFrames} onChange={(e) => setAllFrames(e.target.checked)} />
          <span>Aplicar em todos os quadros da camada</span>
        </label>

        </fieldset>
        {error && <span role="alert">{error}</span>}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <button
            onClick={handleReset}
            disabled={busy || isNoop}
            style={{
              padding: '6px 9px',
              borderRadius: 6,
              border: '1px solid #3c4049',
              background: '#2a2d34',
              color: isNoop ? '#6b7280' : '#d1d5db',
              cursor: isNoop ? 'default' : 'pointer',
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
              disabled={busy || isBlocked || isNoop}
              style={{
                padding: '6px 13px',
                borderRadius: 6,
                border: 'none',
                background: isBlocked || isNoop ? '#374151' : '#2563eb',
                color: isBlocked || isNoop ? '#9ca3af' : '#fff',
                fontWeight: 600,
                cursor: isBlocked || isNoop ? 'default' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5
              }}
            >
              <Check size={14} />
              {busy ? "Aplicando…" : "Aplicar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
