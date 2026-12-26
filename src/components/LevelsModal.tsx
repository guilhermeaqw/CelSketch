import { previewLevels } from './levelsPreview';
import { addLiveFilter } from '../store/liveFilters';
import { AdjustmentPanel } from './AdjustmentPanel';
import { useLevelsApply } from './useLevelsApply';
import { LevelsControls } from './LevelsControls';
import React, { useLayoutEffect, useState, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { SlidersHorizontal } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useFilterTarget } from './useFilterTarget';
import { DEFAULT_LEVELS, isNoopLevels } from '../utils/levelsUtils';

export const LevelsModal: React.FC = () => {
  const {
    levelsModalOpen, contrastOnly, selectedLayerIds, polys, width, height,
    setLevelsModalOpen,
    setLevelsPreview,
    applyLayerLevels
  } = useHarmonyStore(
    useShallow((s) => ({
      levelsModalOpen: s.levelsModalOpen,
      selectedLayerIds: s.selectedLayerIds,
      polys: s.activeSelectionPolys,
      width: s.canvasWidth,
      height: s.canvasHeight,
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
  const [editable,setEditable]=useState(true);
  const [allFrames, setAllFrames] = useState(false);

  const { activeLayer, currentFrame, hasSelection, activeSelectionInverted } =
    useFilterTarget(allFrames);
  const { apply, cancel, busy, error } = useLevelsApply(levelsModalOpen);
  const isBlocked = !activeLayer || activeLayer.locked || (!editable && (activeLayer.type === 'folder'||activeLayer.adjustment)) || activeLayer.type === 'camera' || activeLayer.type==='peg' || !!activeLayer.paintMask;
  const adj = { blackPoint, gamma, whitePoint, brightness, contrast };
  const isNoop = isNoopLevels(adj);

  useLayoutEffect(() => {
    if (levelsModalOpen) {
      setBlackPoint(0);
      setGamma(1);
      setWhitePoint(255);
      setBrightness(0);
      setContrast(0);
      setPreviewEnabled(true);
      setEditable(true);setAllFrames(false);
    }
  }, [levelsModalOpen, contrastOnly]);

  useLayoutEffect(() => {
    if (!levelsModalOpen || !previewEnabled || isBlocked || isNoop) return;
    const value = { blackPoint, gamma, whitePoint, brightness, contrast };
    if (editable) {
      return previewLevels(useHarmonyStore.getState(), contrastOnly ? 'contrast' : 'levels', value, allFrames);
    }
    setLevelsPreview({ ...value, allFrames });
    return () => setLevelsPreview(null);
  }, [levelsModalOpen, previewEnabled, isBlocked, isNoop, editable, contrastOnly,
    blackPoint, gamma, whitePoint, brightness, contrast, allFrames, setLevelsPreview,
    activeLayer, selectedLayerIds, currentFrame, polys, activeSelectionInverted, width, height]);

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

    if(editable){addLiveFilter({kind:contrastOnly?'contrast':'levels',value:{blackPoint,gamma,whitePoint,brightness,contrast}},allFrames);handleClose();return}
    if (hasSelection) {
      void apply({ blackPoint, gamma, whitePoint, brightness, contrast }, handleClose);
      return;
    } else {
      applyLayerLevels({ blackPoint, gamma, whitePoint, brightness, contrast }, allFrames);
    }
    handleClose();
  }, [
    editable,contrastOnly,isBlocked,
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

  if (!levelsModalOpen) return null;
  return <AdjustmentPanel title={contrastOnly ? 'Contraste' : 'Níveis'} icon={<SlidersHorizontal size={17}/>}
    target={isBlocked ? (activeLayer?.locked ? 'Camada bloqueada' : 'Selecione uma camada de desenho') :
      activeLayer?.name || 'Sem nome'}
    scope={hasSelection ? (activeSelectionInverted ? 'Seleção invertida' : 'Seleção') : allFrames ? 'Todos' : 'Quadro '+currentFrame}
    blocked={isBlocked} preview={previewEnabled} onPreview={setPreviewEnabled}
    allFrames={allFrames} onFrames={setAllFrames} noop={isNoop} busy={busy} error={error}
    close={handleClose} reset={handleReset} apply={handleApply}>
    <label className="adj-frames"><input data-live-filter type="checkbox" checked={editable} onChange={e=>setEditable(e.target.checked)}/>Criar camada de ajuste</label>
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
  </AdjustmentPanel>;
};
