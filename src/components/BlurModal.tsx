import { previewFilter } from './levelsPreview';
import { addLiveFilter } from '../store/liveFilters';
import { AdjustmentPanel } from './AdjustmentPanel';
import { useBlurApply } from './useBlurApply';
import { BlurControls } from './BlurControls';
import React, { useEffect, useState, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Wind } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useFilterTarget } from './useFilterTarget';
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
  const [editable,setEditable]=useState(true);
  const [allFrames, setAllFrames] = useState(false);

  const { activeLayer, currentFrame, hasSelection, activeSelectionInverted, applySelection } =
    useFilterTarget(allFrames);
  const isBlocked = !activeLayer || activeLayer.locked || (!editable && (activeLayer.type === 'folder'||activeLayer.adjustment)) || activeLayer.type === 'camera' || activeLayer.type==='peg' || !!activeLayer.paintMask;
  const job = useBlurApply(blurModalOpen);
  const large = useHarmonyStore(s=>s.canvasWidth*s.canvasHeight > 4_000_000);
  const cfg = { mode, radius, angle, direction, radialStyle, centerX, centerY };
  const isNoop = isNoopBlur(cfg);

  useEffect(() => {
    if (blurModalOpen) {
      setPreviewEnabled(true);
      setEditable(true);setAllFrames(false);
    } else {
      setBlurPreview(null);
    }
  }, [blurModalOpen, setBlurPreview]);

  useEffect(() => {
    if (!blurModalOpen) return;
    if(editable){
      setBlurPreview(null);
      if(!previewEnabled||isBlocked||isNoop)return;
      let clear:(()=>void)|undefined;
      const timer=setTimeout(()=>{
        clear=previewFilter(useHarmonyStore.getState(),{kind:'blur',value:cfg},allFrames);
      },large?90:16);
      return ()=>{clearTimeout(timer);clear?.()};
    }
    if (!previewEnabled || isBlocked || isNoop) {
      setBlurPreview(null);
    } else {
      const refresh = () => setBlurPreview({ mode, radius, angle, direction, radialStyle, centerX, centerY, allFrames });
      if (!large) return refresh();
      const timer = setTimeout(refresh,90);
      return () => clearTimeout(timer);
    }
  }, [editable, activeLayer, currentFrame, large, blurModalOpen, mode, radius, angle, direction, radialStyle, centerX, centerY, allFrames, previewEnabled, isBlocked, isNoop, setBlurPreview]);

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
    if(editable){addLiveFilter({kind:'blur',value:cfg},allFrames);handleClose();return}
    if (large || allFrames) return void job.apply(cfg,allFrames,handleClose);
    if (hasSelection) applySelection('blur', (source, output) => applyBlurToCanvas(source, output, cfg));
    else applyLayerBlur(cfg, allFrames);
    handleClose();
  };

  if (!blurModalOpen) return null;
  return <AdjustmentPanel title="Desfoque" icon={<Wind size={17}/>}
    target={isBlocked ? (activeLayer?.locked ? 'Camada bloqueada' : 'Selecione uma camada de desenho') :
      activeLayer?.name || 'Sem nome'}
    scope={hasSelection ? (activeSelectionInverted ? 'Seleção invertida' : 'Seleção') : allFrames ? 'Todos' : 'Quadro '+currentFrame}
    blocked={isBlocked} preview={previewEnabled} onPreview={setPreviewEnabled}
    allFrames={allFrames} onFrames={setAllFrames} noop={isNoop} busy={job.busy} error={job.error}
    close={handleClose} reset={handleReset} apply={handleApply}>
    <label className="adj-frames"><input data-live-filter type="checkbox" checked={editable} onChange={e=>setEditable(e.target.checked)}/>Criar camada de ajuste</label>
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
  </AdjustmentPanel>;
};
