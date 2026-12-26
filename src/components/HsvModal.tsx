import { addLiveFilter } from '../store/liveFilters';
import { AdjustmentPanel } from './AdjustmentPanel';
import { HsvControls } from './HsvControls';
import React, { useEffect, useState, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Sliders } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useFilterTarget } from './useFilterTarget';
import { applyHslToCanvas, isNoopHsv } from '../utils/hsvUtils';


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
  const [editable,setEditable]=useState(false);
  const [allFrames, setAllFrames] = useState(false);

  const { activeLayer, targetCount, currentFrame, hasSelection: lassoSelection, activeSelectionInverted, applySelection } =
    useFilterTarget(allFrames);
  const isBlocked = editable ? !activeLayer || activeLayer.locked || !!activeLayer.paintMask ||
    !['folder','drawing'].includes(activeLayer.type) : targetCount===0;
  // Several layers selected: Ctrl+U adjusts all of them, lasso aside.
  const hasSelection = lassoSelection && targetCount <= 1;
  const isNoop = isNoopHsv({ h: hue, s: sat, v: val });

  useEffect(() => {
    if (hsvModalOpen) {
      setHue(0);
      setSat(0);
      setVal(0);
      setPreviewEnabled(true);
      setEditable(false);setAllFrames(false);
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

    if(editable){addLiveFilter({kind:'hsv',value:{h:hue,s:sat,v:val}},allFrames);handleClose();return}
    if (hasSelection) {
      applySelection('hsv', (source, output) => applyHslToCanvas(source, output, { h: hue, s: sat, v: val }));
    } else {
      applyLayerHsv(hue, sat, val, allFrames);
    }
    handleClose();
  }, [
    editable,isBlocked,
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

  if (!hsvModalOpen) return null;
  return <AdjustmentPanel title="Matiz e saturação" icon={<Sliders size={17}/>}
    target={isBlocked ? (activeLayer?.locked ? 'Camada bloqueada' : 'Selecione uma camada de desenho') :
      targetCount > 1 ? `${targetCount} camadas` : activeLayer?.name || 'Sem nome'}
    scope={hasSelection ? (activeSelectionInverted ? 'Seleção invertida' : 'Seleção') : allFrames ? 'Todos' : 'Quadro '+currentFrame}
    blocked={isBlocked} preview={previewEnabled} onPreview={setPreviewEnabled}
    allFrames={allFrames} onFrames={setAllFrames} noop={isNoop}
    close={handleClose} reset={handleReset} apply={handleApply}>
    <label className="adj-frames"><input data-live-filter type="checkbox" checked={editable} onChange={e=>setEditable(e.target.checked)}/>Criar camada de ajuste</label>
    <HsvControls
      hue={hue}
      sat={sat}
      val={val}
      setHue={setHue}
      setSat={setSat}
      setVal={setVal}
    />
  </AdjustmentPanel>;
};
