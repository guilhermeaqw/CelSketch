import type { Point } from '../../types/harmony';

// Fit the local tangent in screen pixels. Only correct lateral quantization,
// never delay motion along the tangent or feed corrected points back into it.
const trails = new WeakMap<Point[], Point[]>();
export function refineSample(points:Point[], sample:Point, zoom:number):Point {
  if (!points.length || !(zoom > 0)) return sample;
  let trail=trails.get(points);
  if(!trail) {
    trail=[points[points.length-1]];
    trails.set(points,trail);
  }
  const last=trail[trail.length-1];
  if (last.x===sample.x && last.y===sample.y) return sample;
  trail.push(sample);
  while(trail.length>12 || Math.hypot(sample.x-trail[0].x,sample.y-trail[0].y)*zoom>14) trail.shift();
  const n=trail.length;
  if(n<4) return sample;
  const dx=sample.x-trail[0].x, dy=sample.y-trail[0].y;
  const length=Math.hypot(dx,dy);
  if(length*zoom<3) return sample;
  const ux=dx/length, uy=dy/length;
  let x=0,y=0,xx=0,xy=0,previous=-Infinity;
  for(const p of trail){
    const a=p.x-sample.x,b=p.y-sample.y;
    const along=a*ux+b*uy, across=b*ux-a*uy;
    if(along<previous || Math.abs(across)*zoom>1) return sample;
    previous=along;
    x+=along;y+=across;xx+=along*along;xy+=along*across;
  }
  const offset=(xx*y-x*xy)/(n*xx-x*x);
  if(!Number.isFinite(offset)||Math.abs(offset)*zoom>.65) return sample;
  return {...sample,x:sample.x-uy*offset,y:sample.y+ux*offset};
}
