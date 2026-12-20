import { useHarmonyStore as store } from '../../store/useHarmonyStore';

type View = { zoom:number; panX:number; panY:number };
export function stepView(s:View, x:number, y:number, factor:number) {
  const zoom = Math.max(.01, Math.min(8,s.zoom*factor));
  const clamp = (n:number) => Math.max(-20000,Math.min(20000,n));
  return {zoom,panX:clamp(x-(x-s.panX)*(zoom/s.zoom)),panY:clamp(y-(y-s.panY)*(zoom/s.zoom))};
}

// Reproject the existing display during a burst. Never make the temporary
// transform part of the document, history, brush input or a saved project.
export function wheelPreview(canvas: HTMLCanvasElement, panel: HTMLElement) {
  let origin: ReturnType<typeof store.getState> | undefined;
  let view: View | undefined;
  let timer: number | undefined;
  const reset = () => {
    if (!origin) return;
    window.clearTimeout(timer);
    canvas.style.removeProperty('transform');
    origin=undefined;
    view=undefined;
  };
  const commit = () => {
    if (!origin || !view) return;
    const target=view;
    reset();
    store.setState(target);
  };
  const unsubscribe=store.subscribe(s=>{
    if (origin && (s.activeSceneId!==origin.activeSceneId || s.zoom!==origin.zoom ||
        s.panX!==origin.panX || s.panY!==origin.panY || s.rotation!==origin.rotation ||
        s.canvasWidth!==origin.canvasWidth || s.canvasHeight!==origin.canvasHeight)) reset();
  });
  const events=['pointerdown','keydown','blur','resize'] as const;
  for(const event of events) window.addEventListener(event,commit,true);
  return {
    step(e:WheelEvent, factor:number){
      const s=store.getState();
      if(s.infiniteCanvas || s.isPlaying || s.activeSelectionPolys?.length || s.symmetryMode!=='none' || e.buttons || s.canvasWidth*s.canvasHeight<8000000 ||
          !s.zoom || (!origin && canvas.style.transform)) {
        commit();
        return false;
      }
      const r=panel.getBoundingClientRect();
      origin??=s;
      view=stepView(view??s,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2,factor);
      const scale=view.zoom/origin.zoom;
      const x=view.panX-origin.panX*scale, y=view.panY-origin.panY*scale;
      canvas.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')';
      window.clearTimeout(timer);
      timer=window.setTimeout(commit,120);
      return true;
    },
    dispose(){
      unsubscribe();
      reset();
      for(const event of events) window.removeEventListener(event,commit,true);
    }
  };
}
