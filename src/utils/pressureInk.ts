import { evaluate } from './brushProgram';
import type { Point, Stroke } from '../types/harmony';
import { linear, response } from './responseCurve';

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
// A single bounded list of endpoints + evaluated alpha, shared by all previews.
// No second bitmap. Overflow and final rendering use the full path.
const capacity = 16384;
const segments = new Float64Array(capacity * 3);
// Snapshot values, since live points can be edited in place. Each sample
// records the last selected point and the next free segment offset.
const samples=new Float64Array(capacity*6);
let prior: {x:number;y:number;scale:number;pad:number;color:string;count:number;end:number;
  stepSquared:number;code:Mapping['inkCode'];seed:number;low:number;high:number;linear:boolean}|undefined;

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
  const spacing=Math.min(size/8,4);
  const step=live && points.length>100 ? Math.max(spacing,Math.min(size*.5,18,spacing*points.length/100)) : spacing;
  const stepSquared=step*step;
  // Programs are immutable (as in brushProgram). Curves can be replaced
  // or edited, and the linear singleton has its own exact fast path.
  const previous=prior;
  const sameMapping=previous && previous.code===code && (code
    ? previous.seed===(mapping.seed??0)
    : previous.low===mapping.opacity[0] && previous.high===mapping.opacity[1] &&
      previous.linear===(mapping.opacity===linear));
  // A forced endpoint needs rechecking only when it becomes interior.
  let prefix=live && previous && sameMapping &&
    first.x===segments[0] && first.y===segments[1] && (first.pressure??1)===samples[2]
    ? Math.min(points.length,previous.count,samples.length/6) : 0;
  const checkSpacing=previous?.stepSquared!==stepSquared;
  let x=first.x,y=first.y,right=x,bottom=y;
  for(let i=1;i<points.length;i++){
    const p=points[i];
    if(i<prefix){
      const j=i*6;
      if(p.x!==samples[j] || p.y!==samples[j+1] || (p.pressure??1)!==samples[j+2] ||
         (code && (p.elapsedMs??0)!==samples[j+3]))prefix=i;
      // A changing preview step only invalidates the prefix at the first
      // changed selection. Earlier decisions still identify the same anchor.
      else if(i<points.length-1 ? checkSpacing || i===previous!.count-1 : samples[j+4]!==i){
        const anchor=points[i===1?0:samples[j-2]];
        if((i<points.length-1 && skipSample(anchor,p,stepSquared))!==(samples[j+4]!==i))prefix=i;
      }
    }
    x=Math.min(x,p.x);y=Math.min(y,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);
  }
  const pad=size+5;
  x-=pad;y-=pad;
  const width=right+pad-x,height=bottom+pad-y;
  // Only the internal opacity texture can use lower resolution. The nib's
  // edge stays at canvas resolution and the released stroke uses full detail.
  const preview=live && points.length>100 && size>=12;
  const scale=Math.min(preview ? .5 : 1,2048/Math.max(width,height));
  if(!field){
    field=document.createElement('canvas');
    field.addEventListener('contextrestored',()=>{prior=undefined;});
  }
  const w=Math.ceil(width*scale),h=Math.ceil(height*scale);
  const resized=field.width<w || field.height<h;
  if(field.width<w)field.width=Math.ceil(w/128)*128;
  if(field.height<h)field.height=Math.ceil(h/128)*128;
  const c=field.getContext('2d')!;

  prior = undefined;
  const reuse = live && !resized && previous && previous.x===x && previous.y===y &&
    previous.scale===scale && previous.pad===pad && previous.color===color &&
    // For larger textures keep batched updates on the original redraw path.
    (previous.end>512*3 ? points.length===previous.count+1 : Math.abs(points.length-previous.count)<=64) &&
    first.x===segments[0] && first.y===segments[1] ? previous.end : 0;
  if(!reuse && !resized){
    c.setTransform(1,0,0,1,0,0);
    c.clearRect(0,0,field.width,field.height);
  }
  c.setTransform(scale,0,0,scale,-x*scale,-y*scale);
  c.lineWidth=pad*2;
  c.strokeStyle=color;
  c.lineCap='round';

  const last=(prefix-1)*6;
  let selected=prefix>1?samples[last+4]:0;
  let a=points[selected];
  let offset=prefix>1?samples[last+5]:3;
  // A new texture transform invalidates pixels but preserves sampled alpha.
  if(!reuse)replayPrefix(c,offset);
  let matching=!!reuse;
  if(live){
    segments[0]=first.x;segments[1]=first.y;
    samples[2]=first.pressure??1;
  }
  for(let i=Math.max(1,prefix);i<points.length;i++){
    const b=points[i];
    const skip=i<points.length-1 && skipSample(a,b,stepSquared);
    if(live && i*6<samples.length){
      const j=i*6;
      samples[j]=b.x;samples[j+1]=b.y;samples[j+2]=b.pressure??1;samples[j+3]=b.elapsedMs??0;
      samples[j+4]=skip?selected:i;samples[j+5]=skip?offset:offset+3;
    }
    if(skip)continue;
    selected=i;
    const pressure=((a.pressure??1)+(b.pressure??1))/2;
    const alpha=code?evaluate(code,pressure,b.x,b.y,mapping.seed??0,b.elapsedMs):response(pressure,mapping.opacity);
    if(matching && (offset>=reuse || segments[offset]!==b.x || segments[offset+1]!==b.y || segments[offset+2]!==alpha)){
      restorePrefix(c,offset,reuse,x,y,scale,pad);
      matching=false;
    }
    if(!matching)paintSegment(c,a.x,a.y,b.x,b.y,alpha);
    if(live && offset<segments.length){
      segments[offset]=b.x;segments[offset+1]=b.y;segments[offset+2]=alpha;
    }
    offset+=3;
    a=b;
  }
  if(matching && offset<reuse)restorePrefix(c,offset,reuse,x,y,scale,pad);
  if(live && offset<=segments.length)prior={x,y,scale,pad,color,count:points.length,end:offset,
    stepSquared,code,seed:mapping.seed??0,low:mapping.opacity?.[0],high:mapping.opacity?.[1],linear:mapping.opacity===linear};
  const pattern=ctx.createPattern(field,'no-repeat');
  if(pattern){
    pattern.setTransform(new DOMMatrix().translateSelf(x,y).scaleSelf(1/scale));
    ctx.fillStyle=pattern;
  }
}

function skipSample(a:Point,b:Point,stepSquared:number){
  return (b.x-a.x)**2+(b.y-a.y)**2<stepSquared && Math.abs((a.pressure??1)-(b.pressure??1))<.025;
}

// Append-only ink field for live ribbon previews. Unlike ribbonInk above,
// the field lives in absolute canvas coordinates at a fixed scale, so growing
// the stroke never moves the texture origin or replays earlier segments:
// each frame only paints segments selected from the new points. Selection
// matches the final render; the final point is not forced, so a decision
// never has to be undone when the next point arrives.
export type RibbonInkField={
  canvas?:HTMLCanvasElement; ctx?:CanvasRenderingContext2D;
  width:number; height:number; scale:number; anchor?:Point; next:number;
};
export function createRibbonInkField():RibbonInkField{
  return {width:0,height:0,scale:1,next:0};
}
export function resetRibbonInkField(field:RibbonInkField){
  field.anchor=undefined; field.next=0;
  if(field.ctx && field.canvas){
    field.ctx.setTransform(1,0,0,1,0,0);
    field.ctx.clearRect(0,0,field.canvas.width,field.canvas.height);
  }
}

export function paintRibbonInkField(
  field:RibbonInkField, target:CanvasRenderingContext2D,
  points:Point[], size:number, color:string, mapping:Mapping, view?:DOMMatrix
):CanvasPattern|null{
  const width=target.canvas.width, height=target.canvas.height;
  if(!width || !height || !points.length)return null;

  const scale=Math.min(view ? Math.min(2,1/Math.hypot(view.a,view.b)) : size>=12 ? .5 : 1, 2048/Math.max(width,height));
  if(!field.canvas){
    field.canvas=document.createElement('canvas');
    field.canvas.addEventListener?.('contextrestored',()=>resetRibbonInkField(field));
  }
  if(field.width!==width || field.height!==height || field.scale!==scale){
    field.canvas.width=Math.ceil(width*scale);
    field.canvas.height=Math.ceil(height*scale);
    field.width=width; field.height=height; field.scale=scale;
    field.ctx=field.canvas.getContext('2d') ?? undefined;
    field.anchor=undefined; field.next=0;
  }
  const c=field.ctx;
  if(!c || c.isContextLost?.())return null;
  const pad=size+5;
  c.setTransform(scale,0,0,scale,0,0);
  if(view)c.transform(view.a,view.b,view.c,view.d,view.e,view.f);
  c.lineWidth=pad*2;
  c.strokeStyle=color;
  c.lineCap='round';
  const step=Math.min(size/8,4);
  const stepSquared=step*step;
  const code=mapping.inkCode;
  if(!field.anchor){
    field.anchor={...points[0]};
    field.next=Math.max(1,field.next);
    // Seed the alpha at the first point so a dot or a still-dense start is
    // visible before the first selected segment; that segment's erase band
    // covers this disc exactly when it is painted.
    const first=field.anchor;
    const alpha=code?evaluate(code,first.pressure??1,first.x,first.y,mapping.seed??0,first.elapsedMs)
      :response(first.pressure??1,mapping.opacity);
    paintSegment(c,first.x,first.y,first.x,first.y,alpha);
  }
  let anchor=field.anchor;
  for(let i=field.next;i<points.length;i++){
    const b=points[i];
    if(skipSample(anchor,b,stepSquared))continue;
    const pressure=((anchor.pressure??1)+(b.pressure??1))/2;
    const alpha=code?evaluate(code,pressure,b.x,b.y,mapping.seed??0,b.elapsedMs)
      :response(pressure,mapping.opacity);
    paintSegment(c,anchor.x,anchor.y,b.x,b.y,alpha);
    anchor={...b};
  }
  field.anchor=anchor;
  field.next=points.length;
  if(view)return null; // Viewport tiles read the field directly without a full pattern snapshot.
  const pattern=target.createPattern(field.canvas,'no-repeat');
  if(pattern)pattern.setTransform(new DOMMatrix().scaleSelf(1/scale));
  return pattern;
}

function paintSegment(c:CanvasRenderingContext2D,x:number,y:number,u:number,v:number,alpha:number){
  c.beginPath();c.moveTo(x,y);c.lineTo(u,v);
  c.globalCompositeOperation='destination-out';
  c.globalAlpha=1;c.stroke();
  c.globalCompositeOperation='source-over';
  c.globalAlpha=alpha;c.stroke();
}

function replayPrefix(c:CanvasRenderingContext2D,end:number){
  for(let i=3;i<end;i+=3){
    paintSegment(c,segments[i-3],segments[i-2],segments[i],segments[i+1],segments[i+2]);
  }
}

// Erase the obsolete tail on whole texture pixels, then repair any earlier
// segments it crossed before painting the new suffix in the original order.
let patch:CanvasRenderingContext2D|undefined;
function restorePrefix(c:CanvasRenderingContext2D,start:number,end:number,x:number,y:number,scale:number,pad:number){
  if(start>=end)return;
  let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
  for(let i=start-3;i<end;i+=3){
    l=Math.min(l,segments[i]);r=Math.max(r,segments[i]);
    t=Math.min(t,segments[i+1]);b=Math.max(b,segments[i+1]);
  }
  const left=Math.floor((l-x-pad)*scale)-2, top=Math.floor((t-y-pad)*scale)-2;
  const width=Math.ceil((r-x+pad)*scale)+2-left,height=Math.ceil((b-y+pad)*scale)+2-top;
  // CPU rasterizers can change stroke antialiasing at a clip boundary.
  // Restore from an unclipped scratch region with a small guard band.
  const guard=8;
  // Rebuilding beats clipping when the sampler changed most of the path.
  // For long paths keep the original full rasterization on tail edits.
  // Repeated tile copies can accumulate antialiasing differences.
  if(end>512*3 || start*2<end || end-start>24 || width+2*guard>256 || height+2*guard>256){
    c.setTransform(1,0,0,1,0,0);
    c.clearRect(0,0,c.canvas.width,c.canvas.height);
    c.setTransform(scale,0,0,scale,-x*scale,-y*scale);
    replayPrefix(c,start);
    return;
  }
  if(!patch){
    const tile=document.createElement('canvas');
    tile.width=tile.height=256;
    patch=tile.getContext('2d')!;
  }
  patch.resetTransform();
  patch.clearRect(0,0,256,256);
  patch.setTransform(scale,0,0,scale,-x*scale-left+guard,-y*scale-top+guard);
  patch.lineWidth=c.lineWidth;
  patch.lineCap=c.lineCap;
  patch.strokeStyle=c.strokeStyle;
  const margin=2*pad+5/scale;
  for(let i=3;i<start;i+=3){
    const ax=segments[i-3],ay=segments[i-2],bx=segments[i],by=segments[i+1];
    if(Math.min(ax,bx)>r+margin || Math.max(ax,bx)<l-margin ||
       Math.min(ay,by)>b+margin || Math.max(ay,by)<t-margin)continue;
    paintSegment(patch,ax,ay,bx,by,segments[i+2]);
  }
  c.save();
  c.resetTransform();
  c.globalAlpha=1;
  c.globalCompositeOperation='source-over';
  c.clearRect(left,top,width,height);
  c.drawImage(patch.canvas,guard,guard,width,height,left,top,width,height);
  c.restore();
}
