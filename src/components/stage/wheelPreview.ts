import { useHarmonyStore as store } from '../../store/useHarmonyStore';

type View = { zoom:number; panX:number; panY:number };
export function stepView(s:View, x:number, y:number, factor:number) {
  const zoom = Math.max(.01, Math.min(8,s.zoom*factor));
  if (zoom===s.zoom) return {zoom,panX:s.panX,panY:s.panY};
  const clamp = (n:number) => Math.max(-20000,Math.min(20000,n));
  return {zoom,panX:clamp(x-(x-s.panX)*(zoom/s.zoom)),panY:clamp(y-(y-s.panY)*(zoom/s.zoom))};
}

// The store and React's paint effect do not necessarily run in one frame.
// Keep the old bitmap projected until the stage draws the committed view.
const pending = new WeakMap<HTMLCanvasElement, {target:View; transform:string}>();
export function releaseWheelPreview(canvas:HTMLCanvasElement, painted?:View) {
  const entry = pending.get(canvas);
  if (!entry) return;
  const {target,transform} = entry;
  if (painted && (painted.zoom!==target.zoom || painted.panX!==target.panX || painted.panY!==target.panY)) return;
  pending.delete(canvas);
  if (canvas.style.transform===transform) canvas.style.removeProperty('transform');
}

// Reproject the existing display during a burst. Never make the temporary
// transform part of the document, history, brush input or a saved project.
export function wheelPreview(canvas: HTMLCanvasElement, panel: HTMLElement, prepare?: (target:View,done:()=>void,current:()=>boolean)=>void) {
  let origin: ReturnType<typeof store.getState> | undefined;
  let view: View | undefined;
  let anchor: { base: View; x: number; y: number; steps: number } | undefined;
  let timer: number | undefined;
  let applied = '';
  const reset = (target?: View) => {
    if (!origin) return;
    window.clearTimeout(timer);
    if (target) pending.set(canvas,{target,transform:applied});
    else if (canvas.style.transform === applied) canvas.style.removeProperty('transform');
    origin=undefined;
    view=undefined;
    anchor=undefined;
  };
  const commit = () => {
    if (!origin || !view) return;
    const target=view;
    const initial=origin;
    if (target.zoom === initial.zoom && target.panX === initial.panX && target.panY === initial.panY) return reset();
    reset(target);
    store.setState(target);
  };
  const unsubscribe=store.subscribe(s=>{
    const waiting=pending.get(canvas);
    if (waiting && (s.zoom!==waiting.target.zoom || s.panX!==waiting.target.panX ||
        s.panY!==waiting.target.panY)) releaseWheelPreview(canvas);
    if (origin && (s.infiniteCanvas!==origin.infiniteCanvas || s.activeSceneId!==origin.activeSceneId || s.zoom!==origin.zoom ||
        s.panX!==origin.panX || s.panY!==origin.panY || s.rotation!==origin.rotation ||
        s.canvasWidth!==origin.canvasWidth || s.canvasHeight!==origin.canvasHeight)) reset();
  });
  const events=['pointerdown','keydown','blur','resize'] as const;
  for(const event of events) window.addEventListener(event,commit,true);
  // Zooming out exposes the panel underneath the transformed canvas.
  // Only continue an existing burst on bare panel space, never over controls.
  const onGapWheel = (e: WheelEvent) => {
    if (origin && e.target === panel && e.deltaY &&
        session.step(e, e.deltaY < 0 ? 1.1 : 1 / 1.1)) e.preventDefault();
  };
  const onMove = (e: PointerEvent) => {
    if (origin && e.buttons) commit();
  };
  panel.addEventListener('wheel', onGapWheel, { passive: false });
  window.addEventListener('pointermove', onMove, true);
  const canTransform = () => {
    if (origin) return canvas.style.transform === applied;
    if (canvas.style.transform) return false;
    const css = window.getComputedStyle(canvas);
    const [x,y] = css.transformOrigin.split(' ').map(parseFloat);
    return css.transform === 'none' && Math.abs(x - canvas.offsetWidth/2) < .5 &&
      Math.abs(y - canvas.offsetHeight/2) < .5;
  };
  const session = {
    step(e:WheelEvent, factor:number): boolean {
      const s=store.getState();
      // A medium document can overflow the native cel cache with only a
      // handful of layers. Coalesce these views without preparing a viewport
      // bitmap that the native compositor could never use.
      const pixels=s.canvasWidth*s.canvasHeight;
      const native=pixels<8000000;
      if(s.infiniteCanvas || s.isPlaying || s.activeSelectionPolys?.length || s.symmetryMode!=='none' || e.buttons ||
          (native && (pixels<1000000 || pixels*s.layers.length<12000000)) ||
          !(s.zoom > 0) || !Number.isFinite(s.zoom) ||
          (window as Window & {__celsketchDrawing?:boolean}).__celsketchDrawing ||
          !canTransform()) {
        commit();
        return false;
      }
      const r=panel.getBoundingClientRect();
      origin??=s;
      const mx=e.clientX-(r.left+r.width/2), my=e.clientY-(r.top+r.height/2);
      const current=view??s;
      const direction=factor===1.1 ? 1 : factor===1/1.1 ? -1 : 0;
      // Count detents from a fixed view so inverse steps retrace identical values.
      if (!anchor || anchor.x!==mx || anchor.y!==my || !direction)
        anchor={base:current,x:mx,y:my,steps:0};
      const {base}=anchor;
      anchor.steps+=direction;
      const multiplier=direction ? 1.1 ** anchor.steps : factor;
      // A fresh target keeps older asynchronous prepares invalid even on return.
      view=multiplier===1
        ? {zoom:base.zoom,panX:base.panX,panY:base.panY}
        : stepView(base,mx,my,multiplier);
      // Discard overshoot so the first reverse step moves away from a limit.
      if (!direction || view.zoom!==base.zoom*multiplier ||
          Math.abs(view.panX)===20000 || Math.abs(view.panY)===20000)
        anchor=undefined;
      const scale=view.zoom/origin.zoom;
      const x=view.panX-origin.panX*scale, y=view.panY-origin.panY*scale;
      canvas.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')';
      applied = canvas.style.transform;
      window.clearTimeout(timer);
      const target=view;
      timer=window.setTimeout(()=>{
        if (native || !prepare || (origin && target.zoom===origin.zoom && target.panX===origin.panX && target.panY===origin.panY)) return commit();
        prepare(target,()=>{if(view===target) commit()},()=>view===target);
      },native ? 110 : prepare ? 32 : 120);
      return true;
    },
    dispose(){
      panel.removeEventListener('wheel', onGapWheel);
      window.removeEventListener('pointermove', onMove, true);
      unsubscribe();
      releaseWheelPreview(canvas);
      reset();
      for(const event of events) window.removeEventListener(event,commit,true);
    }
  };
  return session;
}
