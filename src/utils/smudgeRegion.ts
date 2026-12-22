import type { SmudgeFrame } from './smudgeAppend';
import type { Point, Stroke } from '../types/harmony';
import { traceSelectionPath } from './selectionUtils';
import { inkPressure, sizePressure } from './pressureInk';
import { getProceduralTip, resampleByDistance } from './brushGeometry';

type Dab = { x:number; y:number; radius:number; strength:number };
const buffers: CanvasRenderingContext2D[] = [];
function buffer(slot:number, w:number, h:number) {
  const c = buffers[slot] ??= document.createElement('canvas').getContext('2d', {willReadFrequently:true})!;
  // Bucket dimensions so a growing live stroke doesn't resize the canvas every frame.
  const width = Math.ceil(w/64)*64, height = Math.ceil(h/64)*64;
  if (c.canvas.width < width || c.canvas.height < height || c.canvas.width*c.canvas.height > width*height*6) {
    if (c.canvas.width !== width) c.canvas.width = width;
    if (c.canvas.height !== height) c.canvas.height = height;
  }
  c.clearRect(0,0,width,height);
  return c;
}

function bounds(ctx:CanvasRenderingContext2D, dabs:Dab[], start:number, end:number, pad:number) {
  let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
  for (let i=start; i<end; i++) {
    const {x,y,radius:r}=dabs[i];
    left=Math.min(left,x-r); top=Math.min(top,y-r);
    right=Math.max(right,x+r); bottom=Math.max(bottom,y+r);
  }
  const x=Math.max(0,Math.floor(left-pad)), y=Math.max(0,Math.floor(top-pad));
  const w=Math.min(ctx.canvas.width,Math.ceil(right+pad))-x;
  const h=Math.min(ctx.canvas.height,Math.ceil(bottom+pad))-y;
  return {x,y,w,h};
}

function clipSource(c:CanvasRenderingContext2D, ctx:CanvasRenderingContext2D, stroke:Stroke, x:number, y:number) {
  if (!stroke.clipPolys?.length) return;
  const m=ctx.getTransform();
  c.setTransform(m.a,m.b,m.c,m.d,m.e-x,m.f-y);
  traceSelectionPath(c,stroke.clipPolys,!!stroke.clipInverted,ctx.canvas.width,ctx.canvas.height);
  c.clip('evenodd');
  c.resetTransform();
}

function soften(ctx:CanvasRenderingContext2D, stroke:Stroke, dabs:Dab[], radius:number) {
  const sigma=Math.max(.65,Math.min(24,radius*.32));
  const {x,y,w,h}=bounds(ctx,dabs,0,dabs.length,Math.ceil(3*sigma)+2);
  if (w<=0 || h<=0) return;
  // Filter one snapshot, never the partially blurred result. Reduce the work
  // resolution for wide kernels, keeping at least two samples per sigma.
  const scale=Math.max(1,Math.floor(sigma/2),Math.ceil(Math.sqrt(w*h/4000000)));
  const sw=Math.ceil(w/scale), sh=Math.ceil(h/scale);
  const src=buffer(0,sw,sh), blurred=buffer(1,sw,sh);
  if (stroke.clipPolys?.length) {
    // Clip before reducing the source. A downsampled boundary pixel would
    // already contain pigment from the unselected side.
    const clipped=scale===1 ? src : buffer(2,w,h);
    clipped.save();
    clipSource(clipped,ctx,stroke,x,y);
    clipped.drawImage(ctx.canvas,x,y,w,h,0,0,w,h);
    clipped.restore();
    if (clipped!==src) src.drawImage(clipped.canvas,0,0,w,h,0,0,sw,sh);
  } else {
    src.drawImage(ctx.canvas,x,y,w,h,0,0,sw,sh);
  }
  blurred.save();
  blurred.filter='blur('+(sigma/scale)+'px)';
  blurred.drawImage(src.canvas,0,0,sw,sh,0,0,sw,sh);
  blurred.restore();
  src.clearRect(0,0,sw,sh);
  const tip=getProceduralTip('soft','#000000');
  src.save();
  src.scale(sw/w,sh/h);
  for (const dab of dabs) {
    const r=dab.radius;
    src.globalAlpha=dab.strength;
    src.drawImage(tip,dab.x-x-r,dab.y-y-r,r*2,r*2);
  }
  src.restore();
  blurred.save();
  blurred.globalCompositeOperation='destination-in';
  blurred.drawImage(src.canvas,0,0,sw,sh,0,0,sw,sh);
  blurred.restore();
  // The renderer already clipped the destination. Preserve its alpha exactly.
  ctx.save();
  ctx.resetTransform();
  ctx.globalAlpha=1;
  ctx.globalCompositeOperation='source-atop';
  ctx.drawImage(blurred.canvas,0,0,sw,sh,x,y,w,h);
  ctx.restore();
}

let reservoir = new Uint8ClampedArray(0);
let visits = new Int32Array(0);
function drag(ctx:CanvasRenderingContext2D, stroke:Stroke, dabs:Dab[], radius:number, frame?:SmudgeFrame) {
  if (dabs.length<2) { frame?.reset(ctx); return; }
  const half=Math.ceil(radius), length=(2*half+1)**2*4;
  if (reservoir.length<length) {
    reservoir=new Uint8ClampedArray(length);
    visits=new Int32Array(length/4);
  }
  // Carry one independent paint sample per bristle. The feather belongs to
  // deposition only; repeatedly masking the reservoir quickly loses pigment.
  let start=frame?.begin(ctx,dabs,half,reservoir,visits) ?? 0;
  // Building the base can itself replay smudges into the shared scratch arrays.
  if (!frame?.resumed) visits.fill(0,0,length/4);
  while (start<dabs.length) {
    let end=start+1;
    const first=dabs[start];
    while (end<dabs.length && Math.abs(dabs[end].x-first.x)<512 && Math.abs(dabs[end].y-first.y)<512) end++;
    const area=bounds(ctx,dabs,start,end,2);
    const {x,y,w,h}=area;
    if (w<=0 || h<=0) { start=end; continue; }
    const work=buffer(0,w,h);
    work.drawImage(ctx.canvas,x,y,w,h,0,0,w,h);
    const image=work.getImageData(0,0,w,h);
    let selection:Uint8ClampedArray|undefined;
    if (stroke.clipPolys?.length) {
      const mask=buffer(1,w,h);
      mask.save();
      clipSource(mask,ctx,stroke,x,y);
      mask.fillRect(0,0,w,h);
      mask.restore();
      selection=mask.getImageData(0,0,w,h).data;
    }
    const run=(from:number,to:number)=>mixDabs(dabs,from,to,area,half,image.data,
      !!stroke.alphaLock,stroke.preset==='blur_drag',stroke.preset==='smudge:pigment',selection);
    if (frame ? frame.mix(ctx,dabs,start,end,area,half,image.data,reservoir,visits,run) : run(start,end)) {
      work.putImageData(image,0,0);
      ctx.save();
      ctx.resetTransform();
      ctx.beginPath();
      ctx.rect(x,y,w,h);
      ctx.clip();
      ctx.globalCompositeOperation='copy';
      ctx.globalAlpha=1;
      ctx.drawImage(work.canvas,0,0,w,h,x,y,w,h);
      ctx.restore();
    }
    start=end;
  }
}

// Blend pairs of byte lanes together when coverage is unchanged.
function mixRGB(from:number, to:number, amount:number) {
  const keep=256-amount;
  const rb=((from&0xff00ff)*keep+(to&0xff00ff)*amount+0x800080)>>>8;
  const g=((from&0xff00)*keep+(to&0xff00)*amount+0x8000)>>>8;
  return (from&0xff000000)|(rb&0xff00ff)|(g&0xff00);
}

function mixDabs(dabs:Dab[], start:number, end:number, area:ReturnType<typeof bounds>,
  half:number, pixels:Uint8ClampedArray, locked:boolean, gentle:boolean, subtractive:boolean, selection?:Uint8ClampedArray) {
  const {x,y,w,h}=area;
  const paint=reservoir, touched=visits, stride=2*half+1;
  const pigment=new Int32Array(paint.buffer), rgba=new Int32Array(pixels.buffer);
  let changed=false;
  for (let i=start; i<end; i++) {
    if (applyDab(i,dabs[i])) changed=true;
  }
  return changed;

  function applyDab(i:number, dab:Dab) {
    let modified=false;
    const r=dab.radius;
    const cx=Math.floor(dab.x)-x, cy=Math.floor(dab.y)-y;
    const fx=dab.x-x-cx-.5, fy=dab.y-y-cy-.5;
    const previous=dabs[i-1];
    const distance=i ? Math.hypot(dab.x-previous.x,dab.y-previous.y) : 0;
    const refresh=1-Math.exp(-distance*(1.58-dab.strength)/r);
    const refreshByte=Math.round(refresh*256);
    const invR2=1/(r*r);
    const limit=Math.ceil(r);
    for (let v=Math.max(-limit,-cy); v<=Math.min(limit,h-1-cy); v++) {
      const dy2=(v-fy)*(v-fy);
      if (dy2>=r*r) continue;
      const extent=Math.sqrt(r*r-dy2);
      const u0=Math.max(-cx,Math.ceil(fx-extent))|0;
      const u1=Math.min(w-1-cx,Math.floor(fx+extent))|0;
      let index=(half+v)*stride+half+u0, pos=(cy+v)*w+cx+u0;
      for (let u=u0; u<=u1; u++,index++,pos++) {
        const j=pos<<2, k=index<<2;
        if (selection && !selection[j+3]) continue;
        // A bristle that left the footprint or selection must pick up fresh paint.
        const active=i>0 && touched[index]===i;
        touched[index]=i+1;
        if (!active || !paint[k+3]) {
          pigment[index]=rgba[pos];
          continue;
        }
        if (pigment[index]===rgba[pos]) continue;
        const q=((u-fx)*(u-fx)+dy2)*invR2;
        const alpha=pixels[j+3], load=paint[k+3];
        const feather=gentle ? Math.max(0,1-q) : 1;
        const weight=dab.strength*(1-q)*(1-q)*feather*(selection ? selection[j+3]/255 : 1);
        if (!subtractive && alpha===load && !locked) {
          const from=rgba[pos], to=pigment[index];
          pigment[index]=mixRGB(to,from,refreshByte);
          rgba[pos]=mixRGB(from,to,Math.round(256*weight));
          if (weight>0) modified=true;
          continue;
        }
        const red=pixels[j], green=pixels[j+1], blue=pixels[j+2];
        const dr=paint[k]-red, dg=paint[k+1]-green, db=paint[k+2]-blue;
        const next=load+(alpha-load)*refresh;
        const mix=next ? alpha*refresh/next : 0;
        // Interpolate coverage instead of compositing the same translucent
        // pigment over itself. A transparent pickup never erases existing ink.
        const added=Math.max(0,load-alpha)*weight;
        const out=locked ? alpha : alpha+added;
        const blend=locked ? (alpha ? weight*load/255 : 0) : out ? weight*load/out : 0;
        if(subtractive && blend>0 && alpha){
          // Approximate subtractive paint by mixing optical densities. Preserve coverage.
          const amount=4*blend*(1-blend);
          const yellowBlue=Math.max(0,Math.min(red,green)-blue)*Math.max(0,db+blue-Math.max(red+dr,green+dg))
            + Math.max(0,Math.min(red+dr,green+dg)-blue-db)*Math.max(0,blue-Math.max(red,green));
          const greenLift=amount*yellowBlue*.0019;
          pixels[j]=red+dr*blend-amount*dr*dr/(2*(red+paint[k]+60));
          pixels[j+1]=green+dg*blend-amount*dg*dg/(2*(green+paint[k+1]+60))+greenLift;
          pixels[j+2]=blue+db*blend-amount*db*db/(2*(blue+paint[k+2]+60));
        }else{
          pixels[j]=red+dr*blend;
          pixels[j+1]=green+dg*blend;
          pixels[j+2]=blue+db*blend;
        }
        paint[k]-=dr*mix;
        paint[k+1]-=dg*mix;
        paint[k+2]-=db*mix;
        paint[k+3]=next;
        if (added>0 && !locked) pixels[j+3]=out;
        if (blend>0) modified=true;
      }
    }
    return modified;
  }
}

export function smudgeRegion(ctx:CanvasRenderingContext2D, points:Point[], stroke:Stroke, opacity:number, eco:number, frame?:SmudgeFrame) {
  if (!points.length || opacity<=0 || stroke.size<=0) {
    frame?.reset(ctx);
    return;
  }
  const soft=stroke.preset==='blur_soft';
  const gentle=stroke.preset==='blur_drag';
  const m=ctx.getTransform();
  const scale=Math.sqrt(Math.abs(m.a*m.d-m.b*m.c));
  if (!scale) return;
  const maxRadius=Math.max(1,Math.min(256,stroke.size*scale*(soft ? .6 : .625)));
  const min=stroke.minSizeRatio??.05;
  const spacing=Math.max(1,Math.min(maxRadius*.38,2)*eco)/scale;
  let radius=0;
  const samples=resampleByDistance(points,spacing);
  const dabs:Dab[]=[];
  let travel=0;
  for (const pt of samples) {
    const p=pt.pressure??1;
    const size=min>=.99 ? 1 : min+(1-min)*sizePressure(stroke,p,pt);
    const r=Math.max(1,maxRadius*Math.max(0,Math.min(1,size)));
    const x=m.a*pt.x+m.c*pt.y+m.e, y=m.b*pt.x+m.d*pt.y+m.f;
    const last=dabs[dabs.length-1];
    const step=gentle ? Math.min(.5,.25*eco) : soft ? .38*eco : Math.min(.72,(.46+Math.min(.16,r/400))*eco);
    const distance=last ? Math.hypot(x-last.x,y-last.y) : 0;
    if (last && pt.t!==1 && distance<Math.min(r,last.radius)*step) continue;
    radius=Math.max(radius,r);
    const pressure=inkPressure(stroke,p,min>=.99 ? 1 : .4+.6*p,pt);
    // Ramp up over the first diameter, independent of input event frequency.
    if (gentle) travel+=distance/r;
    const gain=gentle ? .32*Math.min(1,travel/2) : soft ? 1.2 : 1.08;
    const strength=Math.max(0,Math.min(1,opacity*pressure*gain));
    dabs.push({x,y,radius:r,strength});
  }
  if (!dabs.some(d=>d.strength>0)) {
    frame?.reset(ctx);
    return;
  }
  if (soft) soften(ctx,stroke,dabs,radius);
  // A constant bristle grid avoids reindexing when pressure grows.
  else drag(ctx,stroke,dabs,frame ? maxRadius : radius,frame);
}
