import { useEffect, useRef, useState } from 'react';
import type { Stroke, Point } from '../../types/harmony';
import type { useStageScene } from './useStageScene';
import { renderStroke } from '../../utils/strokePainter';

type Props = {
  stroke:Stroke;
  scene:ReturnType<typeof useStageScene>;
  map:(x:number,y:number)=>Point;
  finish:(value:Stroke|null)=>void;
};

export function CurveHandles({stroke,scene,map,finish}:Props){
  const [points,setPoints]=useState(stroke.points);
  const {canvasWidth:w,canvasHeight:h,panX,panY,zoom:z,flipX,rotation}=scene;
  const preview=useRef<HTMLCanvasElement>(null);
  const drag=useRef<{id:number,index:number}>();
  const [a,p,q,b]=points;
  const accept=()=>finish({...stroke,points});
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.key!=='Enter' && e.key!=='Escape')return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if(!e.repeat)e.key==='Enter'?accept():finish(null);
    }
    window.addEventListener('keydown',key,true);
    return ()=>window.removeEventListener('keydown',key,true);
  });
  useEffect(()=>{
    const canvas=preview.current!;
    const draw=()=>{
      const {clientWidth,clientHeight}=canvas;
      const dpr=window.devicePixelRatio||1;
      const width=Math.round(clientWidth*dpr),height=Math.round(clientHeight*dpr);
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==height)canvas.height=height;
      const ctx=canvas.getContext('2d');
      if(!ctx)return;
      ctx.clearRect(0,0,width,height);
      ctx.save();
      ctx.scale(dpr,dpr);
      ctx.translate(clientWidth/2+panX,clientHeight/2+panY);
      ctx.rotate(rotation*Math.PI/180);
      ctx.scale(flipX?-z:z,z);
      ctx.translate(-w/2,-h/2);
      if(!scene.infiniteCanvas){ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();}
      renderStroke(ctx,{...stroke,points});
      ctx.restore();
    };
    const resize=new ResizeObserver(draw);
    resize.observe(canvas);
    draw();
    return ()=>resize.disconnect();
  },[points,stroke,w,h,panX,panY,z,flipX,rotation,scene.infiniteCanvas]);
  return <div data-curve-editor style={{position:'absolute',inset:0,zIndex:10,touchAction:'none'}}
    onPointerDown={e=>e.stopPropagation()}>
    <canvas ref={preview} style={{position:'absolute',width:'100%',height:'100%',pointerEvents:'none'}}/>
    <svg width="100%" height="100%" style={{position:'absolute',touchAction:'none'}}
      onPointerMove={e=>{
        const d=drag.current;
        if(!d || d.id!==e.pointerId)return;
        const pt=map(e.clientX,e.clientY);
        setPoints(old=>old.map((v,i)=>i===d.index?pt:v));
      }}
      onLostPointerCapture={()=>{drag.current=undefined}}>
      <g style={{transform:'translate(50%,50%)'}}>
        <g transform={`translate(${panX} ${panY}) rotate(${rotation}) scale(${flipX?-z:z} ${z}) translate(${-w/2} ${-h/2})`}>
          <path d={`M${a.x} ${a.y}L${p.x} ${p.y}M${q.x} ${q.y}L${b.x} ${b.y}`}
            stroke="#599de4" strokeWidth={1.5/z} strokeDasharray={`${5/z} ${3/z}`}/>
          {points.map((pt,index)=><circle key={index} cx={pt.x} cy={pt.y} r={6/z}
            stroke="#172c49" strokeWidth={1.5/z} fill={index===1||index===2?'#89d9ff':'white'}
            style={{cursor:'grab'}} onPointerDown={e=>{
              if(e.button!==0 || drag.current)return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current={id:e.pointerId,index};
            }}/>)}
        </g>
      </g>
    </svg>
    <div style={{position:'absolute',bottom:22,left:'50%',transform:'translateX(-50%)',display:'flex',gap:8,
      padding:8,background:'var(--bg-panel)',color:'var(--text-main)',alignItems:'center',borderRadius:6,fontSize:12}}>
      <span>Arraste as alças</span>
      <button onClick={()=>finish(null)}>Cancelar (Esc)</button>
      <button onClick={accept}>Aplicar (Enter)</button>
    </div>
  </div>;
}
