import type { Inputs } from './useStagePaint';
import type { DrawingLayer } from '../../types/harmony';

type Layers=DrawingLayer[];
type State={view:object;geometry:string;layers:Layers;flip?:number;copies:Map<boolean,HTMLCanvasElement>};
// A restored frame may reuse its matching Navigator miniature. An opaque
// token never retains the layer list or the full viewport canvas.
const tokens = new WeakMap<Layers,object>();
const saved = new WeakMap<HTMLCanvasElement,object>();
export function visibilityToken(layers:Layers) {
  let id=tokens.get(layers);
  if (!id) tokens.set(layers,id={});
  return id;
}
const prior=new WeakMap<HTMLCanvasElement,State>();

// Only the exact inverse of a visibility toggle can reuse the earlier result.
// Stroke lists, all other layer properties and the entire view must still match.
export function visibilityChange(a:Layers,b:Layers) {
  if (a.length!==b.length || a===b) return -1;
  let changed=-1;
  for(let i=0;i<a.length;i++){
    if(a[i]===b[i]) continue;
    if(changed!==-1 || !!a[i].visible===!!b[i].visible)return -1;
    const keys=Object.keys(a[i]) as (keyof DrawingLayer)[];
    if(keys.length!==Object.keys(b[i]).length ||
        keys.some(k=>k!=='visible' && (!Object.prototype.hasOwnProperty.call(b[i],k) || !Object.is(a[i][k],b[i][k]))))return -1;
    changed=i;
  }
  return changed;
}

export function reuseVisibility(ctx:CanvasRenderingContext2D,view:object,s:Inputs['scene'],
  rect:{width:number;height:number},dpr:number,eligible:boolean) {
  const canvas=ctx.canvas;
  const state=prior.get(canvas);
  const geometry=[canvas.width,canvas.height,rect.width,rect.height,dpr,s.panX,s.panY,s.activeLayerId].join('/');
  // Hold at most two screen-sized copies (16 MiB total), never document bitmaps.
  const allowed=eligible && !s.isEcoMode && canvas.width*canvas.height<=2097152 && s.layers.length>=8;
  const reset=()=>{
    state?.copies.forEach(c=>{c.width=0;});
    prior.delete(canvas);
    tokens.delete(s.layers);
    if(allowed)prior.set(canvas,{view,geometry,layers:s.layers,copies:new Map()});
    return false;
  };
  if(!allowed || !state || state.view!==view || geometry!==state.geometry)return reset();
  const index=visibilityChange(state.layers,s.layers);
  if(index===-1 || (state.flip!==undefined && state.flip!==index))return reset();
  const before=!!state.layers[index].visible;
  if(!state.copies.has(before)){
    const copy=document.createElement('canvas');
    copy.width=canvas.width;
    copy.height=canvas.height;
    const target=copy.getContext('2d');
    if(!target || target.isContextLost?.())return reset();
    target.drawImage(canvas,0,0);
    copy.addEventListener('contextlost',()=>{if(prior.get(canvas)===state)prior.delete(canvas);});
    saved.set(copy,visibilityToken(state.layers));
    state.copies.set(before,copy);
  }
  state.layers=s.layers;
  state.flip=index;
  const cached=state.copies.get(!before);
  if(!cached || cached.getContext('2d')?.isContextLost?.())return false;
  tokens.set(s.layers,saved.get(cached)!);
  ctx.save();
  ctx.resetTransform();
  ctx.drawImage(cached,0,0);
  ctx.restore();
  return true;
}
