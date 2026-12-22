import type { LayerEffects } from '../types/harmony';

type Outline = NonNullable<LayerEffects['outline']>;
export const defaultOutline:Outline = {enabled:false,width:4,color:'#15151b',blur:0};

// Only borrowed until drawImage returns. Two shared surfaces for the whole stack,
// independent of the number of layers, frames and history entries.
let pair:HTMLCanvasElement[] | undefined;
let release:ReturnType<typeof setTimeout> | undefined;
function buffers(width:number,height:number) {
  pair ??= [document.createElement('canvas'),document.createElement('canvas')];
  for (const canvas of pair) {
    if(canvas.width!==width)canvas.width=width;
    if(canvas.height!==height)canvas.height=height;
  }
  if(release)clearTimeout(release);
  release=setTimeout(()=>{
    for(const canvas of pair??[])canvas.width=0;
    pair=undefined;
  },1500);
  return pair;
}

export function outlined(source:HTMLCanvasElement, outline?:Outline, scale=1) {
  if (!outline?.enabled || !source.width || !source.height || !(scale>0))return source;
  const radius=Math.min(128,Math.max(1,outline.width))*scale;
  const blur=Math.min(64,Math.max(0,outline.blur))*scale;
  if(!Number.isFinite(radius+blur))return source;
  const {width,height}=source;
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
  return target.canvas;
}
