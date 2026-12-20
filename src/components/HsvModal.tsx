import { HsvControls } from './HsvControls';
import { useFilterShortcuts } from './useFilterShortcuts';
import './HsvModal.css';
import React, { useEffect, useState, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Sliders, X, Check, RotateCcw, Eye, EyeOff, Lock } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useFilterTarget } from './useFilterTarget';
import { useHsvPanel } from './useHsvPanel';
import { applyHslToCanvas, isNoopHsv } from '../utils/hsvUtils';

function allowHsvEnter(e: KeyboardEvent) {
  return !e.isComposing && !e.repeat && !(e.target instanceof HTMLButtonElement);
}

export const HsvModal: React.FC = () => {
  const {
    hsvModalOpen,
    setHsvModalOpen,
    setHsvPreview,
    applyLayerHsv
  } = useHarmonyStore(
    useShallow((s) => ({
      hsvModalOpen: s.hsvModalOpen,
      setHsvModalOpen: s.setHsvModalOpen,
      setHsvPreview: s.setHsvPreview,
      applyLayerHsv: s.applyLayerHsv
    }))
  );

  const [hue, setHue] = useState(0);
  const [sat, setSat] = useState(0);
  const [val, setVal] = useState(0);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [allFrames, setAllFrames] = useState(false);
  const { pos, panelRef, handleHeaderPointerDown, handleHeaderPointerMove, handleHeaderPointerUp } =
    useHsvPanel(hsvModalOpen);

  const { activeLayer, targetCount, currentFrame, hasSelection: lassoSelection, activeSelectionInverted, applySelection } =
    useFilterTarget(allFrames);
  const isBlocked = targetCount === 0;
  // Several layers selected: Ctrl+U adjusts all of them, lasso aside.
  const hasSelection = lassoSelection && targetCount <= 1;
  const isNoop = isNoopHsv({ h: hue, s: sat, v: val });

  useEffect(() => {
    if (hsvModalOpen) {
      setHue(0);
      setSat(0);
      setVal(0);
      setPreviewEnabled(true);
      setAllFrames(false);
    } else {
      setHsvPreview(null);
    }
  }, [hsvModalOpen, setHsvPreview]);

  useEffect(() => {
    if (!hsvModalOpen) return;
    if (!previewEnabled || isBlocked || isNoop) {
      setHsvPreview(null);
    } else {
      setHsvPreview({ h: hue, s: sat, v: val, allFrames });
    }
  }, [hsvModalOpen, hue, sat, val, allFrames, previewEnabled, isBlocked, isNoop, setHsvPreview]);

  const handleClose = useCallback(() => {
    setHsvPreview(null);
    setHsvModalOpen(false);
  }, [setHsvPreview, setHsvModalOpen]);

  const handleReset = useCallback(() => {
    setHue(0);
    setSat(0);
    setVal(0);
  }, []);

  const handleApply = useCallback(() => {
    if (isBlocked) {
      handleClose();
      return;
    }
    if (isNoop) {
      handleClose();
      return;
    }

    if (hasSelection) {
      applySelection('hsv', (source, output) => applyHslToCanvas(source, output, { h: hue, s: sat, v: val }));
    } else {
      applyLayerHsv(hue, sat, val, allFrames);
    }
    handleClose();
  }, [
    isBlocked,
    isNoop,
    hasSelection,
    applySelection,
    hue,
    sat,
    val,
    allFrames,
    applyLayerHsv,
    handleClose
  ]);

  // Enter to apply, Escape to cancel
  useFilterShortcuts(hsvModalOpen, handleClose, handleApply, allowHsvEnter);

  if (!hsvModalOpen) return null;

  return (
    <div
      className="studio-dialog hsv-panel"
      ref={panelRef}
      role="dialog"
      aria-label="Matiz, saturação e luminosidade"
      style={pos ? { left: pos.x, top: pos.y, right: 'auto' } : undefined}
    >
      {/* Draggable Header */}
      <div
        className="hsv-heading"
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        onLostPointerCapture={handleHeaderPointerUp}

      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600 }}>
          <Sliders size={14} color="var(--signal)" />
          <span>Matiz / Saturação / Luminosidade</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            onClick={() => setPreviewEnabled((p) => !p)}
            aria-pressed={previewEnabled}
            title={previewEnabled ? 'Ocultar prévia (ver original)' : 'Mostrar prévia'}
            style={{
              background: previewEnabled ? 'var(--selection-wash)' : 'transparent',
              border: '1px solid ' + (previewEnabled ? 'var(--accent-blue)' : 'var(--studio-line)'),
              borderRadius: 5,
              color: previewEnabled ? 'var(--signal)' : 'var(--text-muted)',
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
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: 3,
              display: 'inline-flex'
            }}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 11 }}>
        {/* Target info badge */}
        <div
          style={{
            fontSize: 11,
            color: isBlocked ? 'var(--hsv-warning)' : 'var(--text-muted)',
            background: isBlocked ? 'color-mix(in srgb, var(--hsv-warning) 10%, transparent)' : 'var(--bg-input)',
            border: '1px solid ' + (isBlocked ? 'color-mix(in srgb, var(--hsv-warning) 40%, transparent)' : 'var(--studio-line)'),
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
            {isBlocked
              ? activeLayer?.type !== 'drawing' || activeLayer.adjustment
                ? 'Selecione uma camada de desenho'
                : 'Camada bloqueada — desbloqueie para editar'
              : targetCount > 1 ? `${targetCount} camadas selecionadas` : `Camada: ${activeLayer?.name || '—'}`}
          </span>
          {!isBlocked && (
            <span style={{ color: hasSelection ? 'var(--signal)' : 'var(--text-muted)', fontWeight: 600, flexShrink: 0 }}>
              {hasSelection
                ? activeSelectionInverted
                  ? 'Seleção Inv.'
                  : 'Seleção'
                : allFrames
                  ? 'Todos Quadros'
                  : `Q${currentFrame}`}
            </span>
          )}
        </div>

        <HsvControls
          hue={hue}
          sat={sat}
          val={val}
          setHue={setHue}
          setSat={setSat}
          setVal={setVal}
        />

        {/* Options */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 2 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', color: 'var(--text-main)' }}>
            <input
              type="checkbox"
              checked={allFrames}
              onChange={(e) => setAllFrames(e.target.checked)}
            />
            <span>{targetCount > 1 ? 'Aplicar em todos os quadros das camadas' : 'Aplicar em todos os quadros da camada'}</span>
          </label>
        </div>

        {/* Actions */}
        <div className="hsv-actions">
          <button
            onClick={handleReset}
            disabled={isNoop}
            title="Zerar todos os controles"
            style={{
              padding: '6px 9px',
              borderRadius: 6,
              border: '1px solid var(--studio-line)',
              background: 'var(--bg-panel-header)',
              color: isNoop ? 'var(--text-muted)' : 'var(--text-main)',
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
                border: '1px solid var(--studio-line)',
                background: 'var(--bg-panel-header)',
                color: 'var(--text-main)',
                cursor: 'pointer'
              }}
            >
              Cancelar
            </button>
            <button
              onClick={handleApply}
              disabled={isBlocked || isNoop}
              style={{
                padding: '6px 13px',
                borderRadius: 6,
                border: 'none',
                background: isBlocked || isNoop ? 'var(--bg-panel-header)' : 'var(--accent-blue)',
                color: isBlocked || isNoop ? 'var(--text-muted)' : 'var(--on-accent)',
                fontWeight: 600,
                cursor: isBlocked || isNoop ? 'default' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5
              }}
            >
              <Check size={14} />
              Aplicar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
