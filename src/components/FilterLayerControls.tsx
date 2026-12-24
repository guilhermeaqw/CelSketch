import type {LiveFilter} from '../store/liveFilters';
import {BlurControls} from './BlurControls';
import {LevelsControls} from './LevelsControls';
import {HsvControls} from './HsvControls';
export function FilterLayerControls({filter,set}:{filter:LiveFilter;set:(f:LiveFilter)=>void}){
  if(filter.kind==='hsv'){
    const {h,s,v}=filter.value;
    return <HsvControls hue={h} sat={s} val={v} setHue={h=>set({...filter,value:{h,s,v}})}
      setSat={s=>set({...filter,value:{h,s,v}})} setVal={v=>set({...filter,value:{h,s,v}})}/>;
  }
  if(filter.kind==='blur'){
    const v=filter.value;
    return <BlurControls {...v} setRadius={r=>set({...filter,value:{...v,radius:typeof r==='number'?r:r(v.radius)}})}
      setMode={mode=>set({...filter,value:{...v,mode}})} setAngle={angle=>set({...filter,value:{...v,angle}})}
      setDirection={direction=>set({...filter,value:{...v,direction}})}
      setRadialStyle={radialStyle=>set({...filter,value:{...v,radialStyle}})}
      setCenterX={centerX=>set({...filter,value:{...v,centerX}})} setCenterY={centerY=>set({...filter,value:{...v,centerY}})}/>;
  }
  const v=filter.value;
  return <LevelsControls {...v} contrastOnly={filter.kind==='contrast'}
    setBlackPoint={blackPoint=>set({...filter,value:{...v,blackPoint}})}
    setWhitePoint={whitePoint=>set({...filter,value:{...v,whitePoint}})}
    setGamma={gamma=>set({...filter,value:{...v,gamma}})}
    setBrightness={brightness=>set({...filter,value:{...v,brightness}})}
    setContrast={contrast=>set({...filter,value:{...v,contrast}})}/>;
}