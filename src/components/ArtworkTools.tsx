import {useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {useHarmonyStore as store} from '../store/useHarmonyStore';
import {ShapeBuilder} from './ShapeBuilder';
import {TipLibrary} from './TipLibrary';
import './ArtworkTools.css';

export default function ArtworkTools({mode,close}:{mode:'tips'|'shapes';close:()=>void}){
  const el=useRef<HTMLDialogElement>(null);
  const [s]=useState(()=>store.getState());
  useLayoutEffect(()=>{
    const node=el.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  return createPortal(<dialog className="cs-art-tool" ref={el} aria-labelledby="art-tool-name"
    onKeyDown={e=>e.stopPropagation()} onCancel={close}>
    <header><strong id="art-tool-name">{mode==='tips'?'Pincéis personalizados':'Construtor de formas'}</strong>
      <button aria-label="Fechar" onClick={close}><X size={16}/></button></header>
    {mode==='tips'?<TipLibrary s={s} close={close}/>:<ShapeBuilder s={s} close={close}/>}
  </dialog>,document.body);
}