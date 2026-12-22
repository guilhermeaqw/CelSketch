import type { Inputs } from './useStagePaint';

type View = Inputs['scene'];
type Size = {width:number;height:number};
type Origin = Size & { content:object; x:number; y:number; dpr:number; copy?:HTMLCanvasElement };
const frames = new WeakMap<HTMLCanvasElement, Origin>();

// Render a complete page at the same subpixel phase when the current pan
// clips its edges. Only translate by whole device pixels outside the gesture.
export function fullPage(s:View,rect:Size,dpr:number) {
  if (s.hsvPreview || s.levelsPreview || s.blurPreview || s.infiniteCanvas || s.cameraViewMode || s.rotation || s.showCameraFrame ||
      s.perspectiveMode || s.symmetryMode !== 'none' || s.isPlaying || s.cropMode ||
      rect.width*rect.height*dpr*dpr> (s.isEcoMode?2100000:4194304)) return;
  const margin=Math.max(2*s.zoom,6)+1;
  const w=(rect.width-s.canvasWidth*s.zoom)/2-margin;
  const h=(rect.height-s.canvasHeight*s.zoom)/2-margin;
  if (w<1/dpr || h<1/dpr) return;
  if (Math.abs(s.panX)<=w && Math.abs(s.panY)<=h) return s;
  return {...s,panX:s.panX-Math.round(s.panX*dpr)/dpr,panY:s.panY-Math.round(s.panY*dpr)/dpr};
}

export function rememberPage(canvas:HTMLCanvasElement,content:object,s:View,rect:Size,dpr:number) {
  frames.set(canvas,{content,x:s.panX,y:s.panY,width:rect.width,height:rect.height,dpr});
}

export function shiftPage(ctx:CanvasRenderingContext2D,content:object,s:View,rect:Size,dpr:number,
    moving:boolean,stable:boolean) {
  const canvas=ctx.canvas;
  const origin=frames.get(canvas);
  if (!origin) return false;
  const x=(s.panX-origin.x)*dpr,y=(s.panY-origin.y)*dpr;
  const dx=Math.round(x),dy=Math.round(y);
  if (!stable || origin.content!==content || origin.width!==rect.width || origin.height!==rect.height ||
      origin.dpr!==dpr || (!moving && (Math.abs(dx-x)>1e-6 || Math.abs(dy-y)>1e-6))) {
    frames.delete(canvas);
    if (origin.copy) origin.copy.width=0;
    return false;
  }
  if (!origin.copy) {
    if (!dx && !dy) return true;
    const copy=document.createElement('canvas');
    copy.width=canvas.width;
    copy.height=canvas.height;
    const target=copy.getContext('2d');
    if (!target) { frames.delete(canvas); return false; }
    target.drawImage(canvas,0,0);
    copy.addEventListener('contextlost',()=>{ if (frames.get(canvas)===origin) frames.delete(canvas); });
    origin.copy=copy;
  }
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle='#141417';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(origin.copy,dx,dy);
  ctx.restore();
  return true;
}
