import { useLayoutEffect, useRef, useState } from 'react';
import { bounds } from './layout';
import { groupFrames } from './groupTree';
import { RefItemContent } from './RefItemContent';
import { Connections } from './BoardTools';
import type {RefItem, RefGroup} from './types';

export type PreviewBoard={name:string; items:RefItem[];groups:RefGroup[];grayscale:boolean};
export function BoardPreview({source,close,merge}:{source:PreviewBoard;close:()=>void;merge:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const host=useRef<HTMLDivElement>(null);
  const [area,setArea]=useState({w:1,h:1});
  const [scale,setScale]=useState(1);
  useLayoutEffect(()=>{
    const el=dialog.current!, panel=host.current!;
    el.showModal();
    const observer=new ResizeObserver(()=>setArea({w:panel.clientWidth,h:panel.clientHeight}));
    observer.observe(panel);
    return ()=>{observer.disconnect();el.close()};
  },[]);
  const {items,groups}=source;
  const box=bounds(items,true,groups);
  const w=Math.max(1,box.maxX-box.minX),h=Math.max(1,box.maxY-box.minY);
  const zoom=Math.min(area.w/w,area.h/h)*.94*scale;
  return <dialog ref={dialog} data-board-preview="" aria-label="Visualizar referências"
    onCancel={close} onDrop={e=>{e.preventDefault();e.stopPropagation()}}>
    <header><span>{source.name}</span>
      <button type="button" onClick={()=>setScale(1)}>Enquadrar</button>
      <button type="button" onClick={merge}>Importar e mesclar</button>
      <button type="button" onClick={close} aria-label="Voltar ao quadro">×</button>
    </header>
    <div ref={host} style={{flex:1,overflow:'auto'}} onWheel={e=>{
      if(e.ctrlKey)setScale(v=>Math.max(1,Math.min(12,v*Math.exp(-e.deltaY*.002))));
    }}>
      <div style={{position:'relative',overflow:'hidden',width:Math.max(area.w,w*zoom),height:Math.max(area.h,h*zoom)}}>
        <div style={{position:'absolute',left:Math.max(0,(area.w-w*zoom)/2),top:Math.max(0,(area.h-h*zoom)/2),
          transformOrigin:'0 0',transform:'scale('+zoom+') translate('+(-box.minX)+'px,'+(-box.minY)+'px)',pointerEvents:'none'}}>
          {groupFrames(groups,items).map(({box:b,group:g})=><div key={g.id} style={{position:'absolute',
            left:b.minX,top:b.minY,width:b.maxX-b.minX,height:b.maxY-b.minY,border:'1px solid '+g.color,color:g.color}}>{g.name}</div>)}
          {items.map(item=><div key={item.id} ref={el=>{if(el)el.inert=true}} style={{position:'absolute',left:item.x,top:item.y,width:item.w,height:item.h,
            transform:'rotate('+(item.rotation??0)+'deg)',filter:source.grayscale?'grayscale(1)':undefined}}>
            <RefItemContent item={item} isSelected={false} dropperMode={false} onSampleColor={()=>{}}
              stepSignal={null} togglePlaySignal={null} boardZoom={zoom} isEditingText={false}
              setItems={()=>{}} onFinishEditing={()=>{}}/>
          </div>)}
          <Connections items={items}/>
        </div>
      </div>
    </div>
  </dialog>
}
