export type TonePoint = [number, number];
const byte = (value:number) => Math.max(0, Math.min(255, Math.round(value)));

// Only interior knots are editable. Older layers carry just the value at 128.
export function tonalPoints(mid=128, points?:TonePoint[]):TonePoint[] {
  const knots = new Map<number,number>();
  if (Array.isArray(points)) {
    for (const point of points) {
      if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) continue;
      const x = byte(point[0]);
      if (x > 0 && x < 255) knots.set(x, byte(point[1]));
    }
  }
  if (!knots.size) return [[128, Number.isFinite(mid) ? byte(mid) : 128]];
  return Array.from(knots).sort(([a],[b]) => a-b);
}

function interpolate(points:TonePoint[]) {
  const knots:TonePoint[] = [[0,0], ...points, [255,255]];
  const slopes = knots.slice(1).map(([x,y],i) =>
    (y-knots[i][1]) / (x-knots[i][0]));
  // Harmonic tangents preserve the legacy midpoint and flatten local extrema.
  const tangents = knots.map((_,i) => {
    if (!i) return slopes[0];
    if (i === slopes.length) return slopes[i-1];
    const a = slopes[i-1], b = slopes[i];
    return a*b > 0 ? 2*a*b/(a+b) : 0;
  });
  return (x:number) => {
    if (x <= 0) return 0;
    if (x >= 255) return 255;
    let i = 0;
    while (knots[i+1][0] < x) i++;
    const [start,y] = knots[i];
    const w = knots[i+1][0]-start, t = (x-start)/w, delta = slopes[i];
    const bend = (1-t)*(tangents[i]-delta) + t*(delta-tangents[i+1]);
    return byte(y + w*t*(delta + (1-t)*bend));
  };
}

export function tonalValue(x:number, mid=128, points?:TonePoint[]) {
  return interpolate(tonalPoints(mid,points))(x);
}

let scratch:HTMLCanvasElement|undefined;
const tables = new Map<string,Uint8ClampedArray>();
export function tonalTable(mid=128, points?:TonePoint[]) {
  const knots = tonalPoints(mid,points);
  const key = JSON.stringify(knots);
  let table = tables.get(key);
  if (!table) {
    const sample = interpolate(knots);
    table = Uint8ClampedArray.from({length:256}, (_,i) => sample(i));
    if (tables.size >= 64) tables.delete(tables.keys().next().value!);
    tables.set(key,table);
  }
  return table;
}

// Consume the result immediately. Never change the layer bitmap or history cache.
// With a region, only that rectangle is copied/scanned; outside pixels of
// the scratch are stale and must not be drawn.
export function applyTonalCurve(source:HTMLCanvasElement, mid=128, points?:TonePoint[],
  region?: { x:number; y:number; width:number; height:number }) {
  if ((!points?.length && (!Number.isFinite(mid) || mid===128)) || !source.width || !source.height) return source;
  const table = tonalTable(mid,points);
  if (table.every((y,x) => y===x)) return source;
  const canvas=scratch??=document.createElement('canvas');
  if(canvas.width!==source.width)canvas.width=source.width;
  if(canvas.height!==source.height)canvas.height=source.height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)return source;
  const r = region && region.width > 0 && region.height > 0 ? region : undefined;
  if (r) {
    ctx.globalCompositeOperation='source-over';
    ctx.clearRect(r.x,r.y,r.width,r.height);
    ctx.drawImage(source,r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);
  } else {
    ctx.globalCompositeOperation='copy';
    ctx.drawImage(source,0,0);
  }
  const pixels=r ? ctx.getImageData(r.x,r.y,r.width,r.height)
    : ctx.getImageData(0,0,canvas.width,canvas.height);
  const data=pixels.data;
  for(let i=0;i<data.length;i+=4){
    if(!data[i+3])continue;
    data[i]=table[data[i]];
    data[i+1]=table[data[i+1]];
    data[i+2]=table[data[i+2]];
  }
  ctx.putImageData(pixels,r?.x ?? 0,r?.y ?? 0);
  return canvas;
}
