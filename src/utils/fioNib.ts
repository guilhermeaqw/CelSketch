import type { Point } from '../types/harmony';

// Bake the broad nib into new freehand samples. Replaying older work,
// resizing, mirroring and incremental tile rendering all read the same widths.
export function shapeFio(points:Point[],start:number,size:number){
  const span=Math.max(2,Math.min(12,size*.42));
  for(let i=Math.max(1,start);i<points.length;i++){
    const p=points[i];
    let j=i-1;
    while(j>0 && i-j<6 && (p.x-points[j].x)**2+(p.y-points[j].y)**2<span*span)j--;
    const dx=p.x-points[j].x,dy=p.y-points[j].y;
    const d2=dx*dx+dy*dy;
    if(d2<1e-6)continue;
    // Slim horizontal strokes, fuller downstrokes, a little extra weight
    // where the nib turns abruptly. Never push past the requested diameter.
    const cross=.94*dy-.342*dx;
    const prev=points[i-1];
    const turn=Math.abs(dx*(p.y-prev.y)-dy*(p.x-prev.x));
    const corner=Math.min(.14,turn/(d2+.1));
    const load=Math.min(1,.68+.31*cross*cross/d2+corner);
    // The stabilizer owns its tip. Don't feed nib pressure back into it.
    points[i]={...p,pressure:(p.pressure??1)*load};
  }
}
