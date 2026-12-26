import type {PostProcessSettings} from '../types/harmony';
import type {Rect} from '../tiles/grid';

// Indexed by document cell, never by the order of repaint or the current frame.
function noise(index:number, seed:number) {
  let v=Math.imul(index+1,0x9e3779b1)^Math.imul(seed,0x85ebca6b);
  v=Math.imul(v^(v>>>16),0x7feb352d);
  v=Math.imul(v^(v>>>15),0x846ca68b);
  return ((v^(v>>>16))>>>0)/4294967296;
}

let strip:HTMLCanvasElement|undefined;

// Each strip samples only its own row (or column). Snapshot it once before
// writing any cells to avoid smearing and a second document-sized surface.
export function paintGlitch(ctx:CanvasRenderingContext2D, p:PostProcessSettings, r:Rect) {
  const mode=p.glitchPattern??1, seed=p.glitchSeed??1;
  const vertical=mode===4, size=Math.max(1,p.glitchSize??32);
  const step=Math.max(1,Math.round(size/(mode===3?6:mode===5?4:1)));
  const offset=vertical?r.x:r.y, stop=offset+(vertical?r.width:r.height);
  const lo=vertical?r.y:r.x, hi=lo+(vertical?r.height:r.width);
  const extent=vertical?ctx.canvas.height:ctx.canvas.width;
  const shift=Math.min(extent-1,Math.round(p.glitchShift||0));
  if(shift<1||hi<=lo||stop<=offset)return;
  const start=Math.max(0,lo-shift), length=Math.min(extent,hi+shift)-start;
  const buffer=strip??=document.createElement('canvas');
  const width=vertical?step:length, height=vertical?length:step;
  if(buffer.width!==width)buffer.width=width;
  if(buffer.height!==height)buffer.height=height;
  const copy=buffer.getContext('2d')!;
  copy.globalCompositeOperation='copy';
  ctx.save();
  ctx.imageSmoothingEnabled=false;
  for(let i=Math.floor(offset/step);i*step<stop;i++){
    const a=Math.max(offset,i*step), span=Math.min(stop,(i+1)*step)-a;
    let ready=false;
    function move(left:number,right:number,delta:number) {
      const d=Math.round(delta);
      // Leave the outer edge intact when the source would leave the canvas.
      const x=Math.max(lo,left,d), n=Math.min(hi,right,extent+d)-x;
      if(!d||n<=0)return;
      if(!ready){
        if(vertical)copy.drawImage(ctx.canvas,a,start,span,length,0,0,span,length);
        else copy.drawImage(ctx.canvas,start,a,length,span,0,0,length,span);
        ready=true;
      }
      const src=x-d-start;
      if(vertical){
        ctx.clearRect(a,x,span,n);
        ctx.drawImage(buffer,0,src,span,n,a,x,span,n);
      }else{
        ctx.clearRect(x,a,n,span);
        ctx.drawImage(buffer,src,0,n,span,x,a,n,span);
      }
    }
    const t=noise(i,seed);
    if(mode===2){
      const cell=step*3;
      for(let j=Math.floor(lo/cell);j*cell<hi;j++){
        const v=noise(j+i*65537,seed);
        if(v<.23)move(j*cell,(j+1)*cell,shift*(v<.115?1:-1)*(.3+.7*t));
      }
    }else if(mode===3){
      move(lo,hi,((i+seed)%2?1:-1)*shift*(.5+t*.5));
    }else if(mode===4){
      if(t<.4)move(lo,hi,shift*(.15+.85*noise(i,seed+23)));
    }else if(mode===5){
      move(lo,hi,shift*(.75*Math.sin(i*.41+seed)+.25*Math.sin(i*.13+seed*3)));
    }else if(t<.28){
      move(lo,hi,shift*(t<.14?-1:1)*(.2+.8*noise(i,seed+17)));
    }
  }
  ctx.restore();
}
