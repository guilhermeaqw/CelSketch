import { useSyncExternalStore } from 'react';
import './styles/designPreview.css';
import './styles/designStage.css';

export const designs = ['prisma','corte','eclipse','classic'] as const;
export type Design = typeof designs[number];
const key = 'celsketch.design.v1';
const params = new URLSearchParams(location.search);
const preview = designs.find(name=>name===params.get('design'));
const enabled = !params.has('mode') || ['launcher','editor'].includes(params.get('mode')!);
const listeners=new Set<()=>void>();
let design:Design = 'classic';

function saved():Design {
  try {
    const id=localStorage.getItem(key);
    return designs.find(name=>name===id) ?? 'corte';
  } catch { return 'corte'; }
}
function apply(next:Design){
  design=next;
  if(next==='classic') delete document.documentElement.dataset.concept;
  else document.documentElement.dataset.concept=next;
  listeners.forEach(fn=>fn());
}
export function selectDesign(next:Design){
  if(!preview) {
    try { localStorage.setItem(key,next); } catch { /* Session only. */ }
  }
  apply(next);
}
if(enabled){
  apply(preview ?? saved());
  if(!preview) window.addEventListener('storage',event=>{
    if(event.key===key || event.key===null) apply(saved());
  });
  if(preview) window.addEventListener('keydown',event=>{
    if(!event.altKey || !event.shiftKey || event.repeat)return;
    const next=designs.find((_,i)=>event.code==='Digit'+(i+1));
    if(next){
      event.preventDefault();
      event.stopImmediatePropagation();
      apply(next);
    }
  },true);
}
function subscribe(fn:()=>void){
  listeners.add(fn);
  return ()=>{listeners.delete(fn)};
}
export const useDesignPreview=()=>useSyncExternalStore(subscribe,()=>design==='classic'?undefined:design);
