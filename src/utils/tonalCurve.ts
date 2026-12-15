/** Three-point monotone cubic. The endpoints stay black and white. */
export function tonalValue(x:number,mid:number){
  const a=mid/128,b=(255-mid)/127;
  const slope=2*a*b/(a+b);
  const left=x<=128;
  const t=left?x/128:(x-128)/127;
  const w=left?128:127;
  const delta=left?a:b;
  const y=(left?0:mid)+w*t*(delta+(1-t)*(left?t*(delta-slope):(1-t)*(slope-delta)));
  return Math.max(0,Math.min(255,Math.round(y)));
}

let scratch:HTMLCanvasElement|undefined;
const tables=new Map<number,Uint8ClampedArray>();
// Consume the result immediately. Never change the layer bitmap or history cache.
export function applyTonalCurve(source:HTMLCanvasElement,mid=128){
  if(!Number.isFinite(mid)||mid===128)return source;
  mid=Math.round(Math.max(0,Math.min(255,mid)));
  let table=tables.get(mid);
  if(!table){
    table=Uint8ClampedArray.from({length:256},(_,i)=>tonalValue(i,mid));
    tables.set(mid,table);
  }
  const canvas=scratch??=document.createElement('canvas');
  if(canvas.width!==source.width)canvas.width=source.width;
  if(canvas.height!==source.height)canvas.height=source.height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)return source;
  ctx.globalCompositeOperation='copy';
  ctx.drawImage(source,0,0);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  const data=pixels.data;
  for(let i=0;i<data.length;i+=4){
    if(!data[i+3])continue;
    data[i]=table[data[i]];
    data[i+1]=table[data[i+1]];
    data[i+2]=table[data[i+2]];
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}
