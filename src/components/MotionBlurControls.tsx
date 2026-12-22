import { useRef } from 'react';
import type { MotionDirection } from '../utils/blurUtils';

interface Props {
  angle: number;
  direction: MotionDirection;
  setAngle: (angle: number) => void;
  setDirection: (direction: MotionDirection) => void;
}

export function MotionBlurControls({ angle, direction, setAngle, setDirection }: Props) {
  const dialDragRef = useRef<boolean>(false);
  const dialRef = useRef<HTMLDivElement | null>(null);

  const updateAngleFromPointer = (clientX: number, clientY: number, snapShift: boolean) => {
    const rect = dialRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let deg = Math.round(((Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 360) % 360);
    if (snapShift) deg = (Math.round(deg / 15) * 15) % 360;
    setAngle(deg);
  };

  const angleRad = (angle * Math.PI) / 180;
  const sign=direction==='backward' ? -1 : 1;
  const x=Math.cos(angleRad)*26*sign, y=Math.sin(angleRad)*26*sign;
  const stop=()=>{dialDragRef.current=false};
  return <>
    <div className="adj-motion">
      <div className="adj-dial" ref={dialRef} title="Arraste para girar. Shift ajusta em passos de 15°."
        onPointerDown={e=>{
          if (e.button || !e.isPrimary) return;
          dialDragRef.current=true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateAngleFromPointer(e.clientX,e.clientY,e.shiftKey);
        }}
        onPointerMove={e=>{
          if(dialDragRef.current && e.currentTarget.hasPointerCapture(e.pointerId))
            updateAngleFromPointer(e.clientX,e.clientY,e.shiftKey);
        }}
        onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
        <svg viewBox="-36 -36 72 72" aria-hidden="true">
          {Array.from({length:24},(_,i)=><path key={i} transform={'rotate('+i*15+')'}
            d={i%6?'M0 -32v2':'M0 -33v6'} stroke="currentColor" opacity={i%6 ? .4 : 1}/>)}
          <g stroke="var(--adj)" strokeWidth="2" fill="var(--adj)">
            <line x1={direction==='both'?-x:0} y1={direction==='both'?-y:0} x2={x} y2={y}/>
            <circle r="2"/><circle cx={x} cy={y} r="3"/>
            {direction==='both' && <circle cx={-x} cy={-y} r="3"/>}
          </g>
        </svg>
      </div>
      <div>
        <label>Ângulo <span><input type="number" min={0} max={360} value={angle}
          onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n))setAngle((Math.round(n)%360+360)%360)}}/>°</span></label>
        <input type="range" aria-label="Ângulo" min={0} max={360} value={angle} onChange={e=>setAngle(e.target.valueAsNumber)}/>
        <div className="adj-segments">{[0,45,90,135].map(v=>
          <button key={v} aria-pressed={angle===v} onClick={()=>setAngle(v)}>{v}°</button>)}</div>
      </div>
    </div>
    <div className="adj-segments" role="group" aria-label="Direção do rastro">
      {([['backward','← Trás'],['both','Ambos'],['forward','Frente →']] as const).map(([d,label])=>
        <button key={d} aria-pressed={direction===d} onClick={()=>setDirection(d)}>{label}</button>)}
    </div>
  </>;
}
