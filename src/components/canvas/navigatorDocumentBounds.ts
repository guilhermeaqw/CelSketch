import type { useHarmonyStore as store } from '../../store/useHarmonyStore';
import { getEffectiveFrameStrokes, getInterpolatedLayerTransform } from '../../utils/canvasRenderer';
import { navigatorCelBounds } from './navigatorBounds';

export function* bounds(s: ReturnType<typeof store.getState>) {
  const w=s.canvasWidth, h=s.canvasHeight;
  if (!s.infiniteCanvas) return {x:0,y:0,w,h};
  let x=0,y=0,right=w,bottom=h;
  let deadline=performance.now()+4;
  const expired=()=>performance.now()>=deadline;
  const reset=()=>{deadline=performance.now()+4};
  for(const layer of s.layers){
    if(expired()){yield;reset()}
    if(layer.type!=='drawing')continue;
    const strokes=getEffectiveFrameStrokes(layer,s.currentFrame);
    if(!strokes.length)continue;
    const k=getInterpolatedLayerTransform(layer,s.currentFrame);
    const m=new DOMMatrix().translate(w/2+k.x,h/2+k.y).rotate(k.rotation).scale(k.scale).translate(-w/2,-h/2);
    const b=yield* navigatorCelBounds(strokes,m,k.scale,expired,reset);
    x=Math.min(x,b.left);y=Math.min(y,b.top);
    right=Math.max(right,b.right);bottom=Math.max(bottom,b.bottom);
  }
  return {x,y,w:right-x,h:bottom-y};
}
