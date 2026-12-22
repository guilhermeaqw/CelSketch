/// <reference lib="es2021.weakref" />
import type { LayerEffects } from '../types/harmony';

type Outline = NonNullable<LayerEffects['outline']>;
export const defaultOutline:Outline = {enabled:false,width:4,color:'#15151b',blur:0};

// Only borrowed until drawImage returns. Two shared surfaces for the whole stack,
// independent of the number of layers, frames and history entries.
type Key = {strokes:object;effects:object;tick:number;view?:string;eco:boolean};
let last:{strokes:WeakRef<object>;effects:WeakRef<object>;source:WeakRef<HTMLCanvasElement>;
  output:HTMLCanvasElement;scale:number;tick:number;view?:string;eco:boolean} | undefined;
let pair:HTMLCanvasElement[] | undefined;
let release:ReturnType<typeof setTimeout> | undefined;
function buffers(width:number,height:number) {
  if(!pair){
    pair=[document.createElement('canvas'),document.createElement('canvas')];
    for(const canvas of pair)canvas.addEventListener('contextrestored',()=>{last=undefined});
  }
  for (const canvas of pair) {
    if(canvas.width!==width)canvas.width=width;
    if(canvas.height!==height)canvas.height=height;
  }
  scheduleRelease();
  return pair;
}
function scheduleRelease(){
  if(release)clearTimeout(release);
  release=setTimeout(()=>{
    for(const canvas of pair??[])canvas.width=0;
    pair=undefined;last=undefined;
  },1500);
}

export function outlined(source:HTMLCanvasElement, outline?:Outline, scale=1,key?:Key) {
  if (!outline?.enabled || !source.width || !source.height || !(scale>0))return source;
  const radius=Math.min(128,Math.max(1,outline.width))*scale;
  const blur=Math.min(64,Math.max(0,outline.blur))*scale;
  if(!Number.isFinite(radius+blur))return source;
  const {width,height}=source;
  // A static layer may be presented hundreds of times under a live stroke.
  // Reuse the existing result, never allocate a third canvas or retain history.
  if(key && last && last.source.deref()===source && last.scale===scale && last.strokes.deref()===key.strokes &&
    last.effects.deref()===key.effects && last.tick===key.tick && last.view===key.view && last.eco===key.eco &&
    last.output.width===width && last.output.height===height && !last.output.getContext('2d')?.isContextLost?.()){
    scheduleRelease();
    return last.output;
  }
  last=undefined;
  const [first,second]=buffers(width,height);
  const a=first.getContext('2d'),b=second.getContext('2d');
  if(!a || !b)return source;
  let input=source, target=a;
  // Expand the silhouette in growing steps. Each pass includes the center
  // so even a single pixel produces a continuous border at large widths.
  for(let remaining=radius,step=1;remaining>0;step*=2) {
    const d=Math.min(step,remaining);
    remaining-=d;
    const diagonal=d*Math.SQRT1_2;
    target.globalCompositeOperation='copy';
    target.drawImage(input,0,0);
    target.globalCompositeOperation='source-over';
    for(const sign of [-1,1]){
      target.drawImage(input,d*sign,0);
      target.drawImage(input,0,d*sign);
      target.drawImage(input,diagonal*sign,diagonal);
      target.drawImage(input,diagonal*sign,-diagonal);
    }
    input=target.canvas;
    target=target===a?b:a;
  }
  const ink=target===a?b:a;
  ink.globalCompositeOperation='source-in';
  ink.fillStyle=/^#[0-9a-f]{6}$/i.test(outline.color)?outline.color:defaultOutline.color;
  ink.fillRect(0,0,width,height);
  ink.globalCompositeOperation='source-over';
  if(blur>0){
    target.clearRect(0,0,width,height);
    target.filter='blur('+blur+'px)';
    target.drawImage(input,0,0);
    target.filter='none';
  }else target=ink;
  target.drawImage(source,0,0);
  if(key && width*height<=8_388_608)last={
    strokes:new WeakRef(key.strokes),effects:new WeakRef(key.effects),source:new WeakRef(source),
    output:target.canvas,scale,tick:key.tick,view:key.view,eco:key.eco};
  return target.canvas;
}
