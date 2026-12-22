import { AdjustmentRange } from './AdjustmentPanel';
interface Props {
  contrastOnly?: boolean;
  blackPoint: number;
  gamma: number;
  whitePoint: number;
  brightness: number;
  contrast: number;
  setBlackPoint: (value: number) => void;
  setGamma: (value: number) => void;
  setWhitePoint: (value: number) => void;
  setBrightness: (value: number) => void;
  setContrast: (value: number) => void;
}

export function LevelsControls({
  contrastOnly, blackPoint, gamma, whitePoint, brightness, contrast,
  setBlackPoint, setGamma, setWhitePoint, setBrightness, setContrast
}: Props) {
  return <>
    {!contrastOnly && <>
      <div className="adj-values" aria-hidden="true" style={{
        background:'linear-gradient(to right,black '+blackPoint/2.55+'%,#808080 '+(blackPoint+(whitePoint-blackPoint)*Math.pow(.5,gamma))/2.55+'%,white '+whitePoint/2.55+'%)'
      }}/>
      <AdjustmentRange label="Sombras (Preto)" min={0} max={Math.max(0,whitePoint-5)} value={blackPoint} change={setBlackPoint} reset={0}/>
      <AdjustmentRange label="Meios-tons" min={25} max={300} value={Math.round(gamma*100)} factor={100} change={setGamma} reset={1}/>
      <AdjustmentRange label="Altas luzes" min={Math.min(255,blackPoint+5)} max={255} value={whitePoint} change={setWhitePoint} reset={255}/>
      <AdjustmentRange label="Brilho" min={-100} max={100} value={brightness} change={setBrightness} reset={0}/>
    </>}
    <AdjustmentRange label="Contraste" min={-100} max={100} value={contrast} change={setContrast} reset={0}/>
  </>;
}
