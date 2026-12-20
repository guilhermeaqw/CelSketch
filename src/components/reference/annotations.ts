import type { RefItem } from './types';

export type XY = [number,number];
export type Mark = XY[];

// Keep annotation points in the media's own coordinate space.
export function localPoint(item:RefItem,[x,y]:XY):XY {
  const r=(item.rotation??0)*Math.PI/180, c=Math.cos(r), s=Math.sin(r);
  const dx=x-item.x-item.w/2,dy=y-item.y-item.h/2;
  return [item.w/2+(item.flipX?-1:1)*(dx*c+dy*s),item.h/2+dy*c-dx*s];
}
const normalize=(it:RefItem,[x,y]:XY):XY=>[x/it.w*1000,y/it.h*1000];
const contains=(it:RefItem,[x,y]:XY)=>x>=0&&y>=0&&x<=it.w&&y<=it.h;

export function annotate(items:RefItem[],points:XY[],fallback:RefItem){
  for(let i=items.length-1;i>=0;i--){
    const item=items[i];
    if(!['image','gif','video'].includes(item.kind)||!contains(item,localPoint(item,points[0])))continue;
    const path=points.map(p=>normalize(item,localPoint(item,p)));
    return items.map(it=>it===item?{...it,marks:[...(it.marks??[]),path]}:it);
  }
  return [...items,fallback];
}

// Cut a polyline against the circular eraser, preserving both surviving ends.
function cut(path:Mark,item:RefItem,[cx,cy]:XY,r:number):Mark[] {
  const result:Mark[]=[];
  let part:Mark=[], changed=false;
  const flush=()=>{if(part.length>1)result.push(part);part=[]};
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i];
    const x=a[0]*item.w/1000-cx,y=a[1]*item.h/1000-cy;
    const dx=(b[0]-a[0])*item.w/1000,dy=(b[1]-a[1])*item.h/1000;
    const len=dx*dx+dy*dy, dot=x*dx+y*dy;
    const disc=dot*dot-len*(x*x+y*y-r*r);
    const root=Math.sqrt(Math.max(0,disc));
    const lo=len?Math.max(0,(-dot-root)/len):0,hi=len?Math.min(1,(-dot+root)/len):0;
    if(!part.length)part.push(a);
    if(hi<=lo && (len || x*x+y*y>r*r)){part.push(b);continue}
    changed=true;
    const at=(t:number):XY=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
    if(lo>0)part.push(at(lo));
    flush();
    if(hi<1 && len)part=[at(hi),b];
  }
  flush();
  return changed?result:[path];
}

export function eraseMarks(items:RefItem[],points:XY[],radius:number) {
  let changed=false;
  const next:RefItem[]=[];
  for(const it of items){
    const free=it.kind==='drawing' && it.ink;
    if(!free && !it.marks?.length){next.push(it);continue}
    const old=free ? free.slice(1).split('M').map(p=>p.split('L').map(v=>v.split(',').map(Number) as XY)) : it.marks!;
    let paths=old;
    for(const point of points){
      const p=localPoint(it,point);
      if(p[0]<-radius || p[1]<-radius || p[0]>it.w+radius || p[1]>it.h+radius)continue;
      paths=paths.flatMap(path=>cut(path,it,p,radius));
      if(!paths.length)break;
    }
    if(paths.length===old.length && paths.every((p,i)=>p===old[i])){next.push(it);continue}
    changed=true;
    if(!free)next.push({...it,marks:paths});
    else if(paths.length)next.push({...it,ink:paths.map(p=>'M'+p.join('L')).join('')});
  }
  return changed?next:items;
}

export function eraserSamples(a:XY,b:XY,radius:number):XY[]{
  const n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/radius));
  return Array.from({length:n},(_,i)=>[a[0]+(b[0]-a[0])*(i+1)/n,a[1]+(b[1]-a[1])*(i+1)/n]);
}
