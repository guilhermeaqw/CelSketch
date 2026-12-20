import {useRef} from 'react';
import type {XY} from './annotations';
import {eraserSamples} from './annotations';

export function ReferenceEraser({zoom,pan,erase}:{zoom:number;pan:{x:number;y:number};erase:(p:XY[],r:number)=>void}){
  const last=useRef<XY>();
  const cursor=useRef<SVGCircleElement>(null);
  function move(e:React.PointerEvent<SVGSVGElement>,down=false){
    const el=e.currentTarget,box=el.getBoundingClientRect();
    const x=e.clientX-box.left,y=e.clientY-box.top;
    cursor.current?.setAttribute('cx',String(x));
    cursor.current?.setAttribute('cy',String(y));
    if(!down&&!el.hasPointerCapture(e.pointerId))return;
    const p:XY=[(x-pan.x)/zoom,(y-pan.y)/zoom];
    erase(eraserSamples(last.current??p,p,11/zoom),11/zoom);
    last.current=p;
  }
  return <svg style={{position:'absolute',inset:0,width:'100%',height:'100%',touchAction:'none',cursor:'none',zIndex:4}}
    onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return;
      e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);last.current=undefined;move(e,true);
    }}
    onPointerMove={e=>move(e)} onPointerUp={e=>move(e)}
    onPointerLeave={()=>cursor.current?.setAttribute('cx','-30')}>
    <circle ref={cursor} cx={-30} cy={-30} r={11} fill="#16161644" stroke="white" strokeWidth={1.5}/>
  </svg>;
}
