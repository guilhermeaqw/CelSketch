import { evaluate } from './brushProgram';
import type { Point, Stroke } from '../types/harmony';
import { response } from './responseCurve';

type Mapping=NonNullable<Stroke['pressureMapping']>;
export function sizePressure(s:Stroke,p:number,pt?:Point){
  const m=s.pressureMapping;
  if(m?.sizeCode)return evaluate(m.sizeCode,p,pt?.x??0,pt?.y??0,m.seed??0,pt?.elapsedMs);
  return s.pressureMapping?response(Math.max(0,Math.min(1,p)),s.pressureMapping.size):p;
}
export function inkPressure(s:Stroke,p:number,original:number,pt?:Point){
  const m=s.pressureMapping;
  if(m?.originalInk)return original;
  if(m?.inkCode)return evaluate(m.inkCode,p,pt?.x??0,pt?.y??0,m.seed??0,pt?.elapsedMs);
  return s.pressureMapping?response(Math.max(0,Math.min(1,p)),s.pressureMapping.opacity):original;
}

// A hard nib must not accumulate opacity where neighbouring segments overlap.
// Paint a bounded alpha field once, then use it as the ribbon's fill.
let field:HTMLCanvasElement|undefined;
export function ribbonInk(ctx:CanvasRenderingContext2D,points:Point[],size:number,color:string,mapping:Mapping,live=false){
  const first=points[0];
  if(!first)return;
  // Uniform pressure needs no texture bounds. Procedural ink can vary with position or time.
  const code=mapping.inkCode;
  if(!code || points.length===1){
    const pressure=first.pressure;
    let i=0;
    while(i<points.length && points[i].pressure===pressure)i++;
    if(i===points.length){
      ctx.globalAlpha*=code?evaluate(code,pressure??1,first.x,first.y,mapping.seed??0,first.elapsedMs):response(pressure??1,mapping.opacity);
      return;
    }
  }
  let x=first.x,y=first.y,right=x,bottom=y;
  for(let i=1;i<points.length;i++){
    const p=points[i];
    x=Math.min(x,p.x);y=Math.min(y,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);
  }
  const pad=size+5;
  x-=pad;y-=pad;
  const width=right+pad-x,height=bottom+pad-y;
  // Only the internal opacity texture can use lower resolution. The nib's
  // edge stays at canvas resolution and the released stroke uses full detail.
  const preview=live && points.length>100 && size>=12;
  const scale=Math.min(preview ? .5 : 1,2048/Math.max(width,height));
  field??=document.createElement('canvas');
  const w=Math.ceil(width*scale),h=Math.ceil(height*scale);
  const resized=field.width<w || field.height<h;
  if(field.width<w)field.width=Math.ceil(w/128)*128;
  if(field.height<h)field.height=Math.ceil(h/128)*128;
  const c=field.getContext('2d')!;
  c.setTransform(1,0,0,1,0,0);
  // Discard the whole previous texture so the next pattern need not copy old pixels.
  if(!resized)c.clearRect(0,0,field.width,field.height);
  c.setTransform(scale,0,0,scale,-x*scale,-y*scale);
  c.lineWidth=pad*2;
  c.strokeStyle=color;
  c.lineCap='round';
  let a=first;
  // Only thin the opacity field during long previews. Keep the full
  // pressure outline, sharp pressure changes and the exact committed ink.
  const spacing=Math.min(size/8,4);
  const step=live && points.length>100 ? Math.max(spacing,Math.min(size*.5,18,spacing*points.length/100)) : spacing;
  for(let i=1;i<points.length;i++){
    const b=points[i];
    if(i<points.length-1 && (b.x-a.x)**2+(b.y-a.y)**2<step*step && Math.abs((a.pressure??1)-(b.pressure??1))<.025)continue;
    c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);
    c.globalCompositeOperation='destination-out';
    c.globalAlpha=1;c.stroke();
    c.globalCompositeOperation='source-over';
    const pressure=((a.pressure??1)+(b.pressure??1))/2;
    c.globalAlpha=code?evaluate(code,pressure,b.x,b.y,mapping.seed??0,b.elapsedMs):response(pressure,mapping.opacity);
    c.stroke();
    a=b;
  }
  const pattern=ctx.createPattern(field,'no-repeat');
  if(pattern){
    pattern.setTransform(new DOMMatrix().translateSelf(x,y).scaleSelf(1/scale));
    ctx.fillStyle=pattern;
  }
}
