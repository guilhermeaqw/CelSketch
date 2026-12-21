import { Children, createContext, useContext, useEffect, useRef, useState, type ComponentProps } from 'react';
import './CorteSample.css';
import { createPortal } from 'react-dom';

export const CorteShelf = createContext(false);

export function CorteSample(props: ComponentProps<'button'>) {
  return useContext(CorteShelf) ? <ShelfButton {...props}/> : <button {...props}/>;
}

function ShelfButton({ children, title, ...button }: ComponentProps<'button'>) {
  const ref = useRef<HTMLButtonElement>(null);
  const enlarged = useRef<HTMLCanvasElement>(null);
  const [anchor, setAnchor] = useState<{left:number;bottom:number}>();
  const timer = useRef<number | undefined>(undefined);
  const [label, stroke] = Children.toArray(children);
  function dismiss() {
    clearTimeout(timer.current);
    setAnchor(undefined);
  }
  function show(delay: number) {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const node = ref.current;
      if (!node || document.querySelector('dialog[open]')) return;
      const rect = node.getBoundingClientRect();
      const rail = node.closest('.rail-bottom')?.getBoundingClientRect();
      setAnchor({left: Math.max(8, Math.min(innerWidth-308, rect.left+rect.width/2-150)),
        bottom:innerHeight-(rail?.top ?? rect.top)+8});
    },delay);
  }
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  useEffect(()=>{
    if (!anchor) return;
    const sample = ref.current?.querySelector('canvas');
    const target = enlarged.current;
    function copy() {
      if (!target || !sample) return;
      const ctx = target.getContext('2d');
      if (!ctx) return;
      target.dataset.ink = sample.parentElement?.dataset.ink ?? 'true';
      ctx.clearRect(0,0,target.width,target.height);
      ctx.drawImage(sample,0,0);
    }
    copy();
    sample?.addEventListener('sample-ready',copy);
    window.addEventListener('resize',dismiss);
    window.addEventListener('scroll',dismiss,true);
    window.addEventListener('blur',dismiss);
    window.addEventListener('keydown',dismiss,true);
    return ()=>{
      sample?.removeEventListener('sample-ready',copy);
      window.removeEventListener('resize',dismiss);
      window.removeEventListener('scroll',dismiss,true);
      window.removeEventListener('blur',dismiss);
      window.removeEventListener('keydown',dismiss,true);
    };
  },[anchor]);
  return <button {...button} ref={ref} aria-label={title}
    onPointerEnter={e=>{if(e.pointerType!=='touch' && !e.buttons)show(140)}}
    onPointerLeave={dismiss} onPointerDown={dismiss} onBlur={dismiss}
    onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))show(0)}}>
    {label}
    {stroke}
    {anchor && createPortal(<div className="corte-proof" style={anchor} aria-hidden="true">
      <strong>{title}</strong>
      <canvas width={220} height={38} ref={enlarged}/>
    </div>,document.body)}
  </button>;
}
