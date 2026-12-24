import { AdjustmentRange } from './AdjustmentPanel';
import { MotionBlurControls } from './MotionBlurControls';
import type { BlurMode, MotionDirection, RadialStyle } from '../utils/blurUtils';

interface Props {
  mode: BlurMode;
  radius: number;
  angle: number;
  direction: MotionDirection;
  radialStyle: RadialStyle;
  centerX: number;
  centerY: number;
  setMode: (value: BlurMode) => void;
  setRadius: React.Dispatch<React.SetStateAction<number>>;
  setAngle: (value: number) => void;
  setDirection: (value: MotionDirection) => void;
  setRadialStyle: (value: RadialStyle) => void;
  setCenterX: (value: number) => void;
  setCenterY: (value: number) => void;
}

export function BlurControls({
  mode, radius, angle, direction, radialStyle, centerX, centerY,
  setMode, setRadius, setAngle, setDirection, setRadialStyle, setCenterX, setCenterY
}: Props) {
  return <>
    <div className="adj-modes" role="group" aria-label="Tipo de desfoque">
      {([['motion','Movimento'],['gaussian','Gaussiano'],['radial','Radial']] as const).map(([id,label]) =>
        <button type="button" key={id} aria-pressed={mode===id} onClick={()=>{
          setMode(id);
          if (id==='gaussian') setRadius(r=>Math.min(60,r));
        }}><span>{label}</span><i aria-hidden="true" data-blur={id}/></button>)}
    </div>
    <AdjustmentRange label={mode==='motion'?'Distância':mode==='gaussian'?'Raio':'Força'}
      min={0} max={mode==='gaussian'?60:80} value={Math.round(radius)} suffix=" px" change={setRadius} reset={18}/>
    {mode==='motion' && <MotionBlurControls angle={angle} direction={direction} setAngle={setAngle} setDirection={setDirection}/>}
    {mode==='radial' && <>
      <div className="adj-segments" role="group" aria-label="Estilo radial">
        <button type="button" aria-pressed={radialStyle==='zoom'} onClick={()=>setRadialStyle('zoom')}>Zoom</button>
        <button type="button" aria-pressed={radialStyle==='spin'} onClick={()=>setRadialStyle('spin')}>Giro</button>
      </div>
      <div className="adj-center">
        <AdjustmentRange label="Centro X" min={0} max={100} value={Math.round(centerX*100)} suffix="%" change={v=>setCenterX(v/100)} reset={50}/>
        <AdjustmentRange label="Centro Y" min={0} max={100} value={Math.round(centerY*100)} suffix="%" change={v=>setCenterY(v/100)} reset={50}/>
      </div>
    </>}
  </>;
}
