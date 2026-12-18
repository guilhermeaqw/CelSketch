import type { Stroke } from '../types/harmony';

export const liveTiles = { count: 0, total: 0, partial: false, time: 0 };
export function reportPaint(canvas: HTMLCanvasElement, count?: number) {
  const total = Math.ceil(canvas.width / 64) * Math.ceil(canvas.height / 64);
  liveTiles.total = total;
  liveTiles.count = count ?? total;
  liveTiles.partial = count !== undefined;
  liveTiles.time = performance.now();
}

// Keep previous coverage to erase retreating tips. Each row is one contiguous
// run, so work and storage are bounded by viewport height, not stroke length.
export class TileRuns {
  private rows = new Map<number, {left:number; right:number}>();
  private used = 0;
  private length = 0;
  private tail?: Stroke['points'][number];

  include(stroke:Stroke, cursor:{x:number;y:number}|null, matrix:DOMMatrix, canvas:HTMLCanvasElement) {
    const {a,d,e,f}=matrix;
    const pad=(stroke.size*2+8)*Math.max(a,d)+14;
    const columns=Math.ceil(canvas.width/64), height=Math.ceil(canvas.height/64);
    const points=stroke.points;
    // Triples cover quadratic bends as well as the straight segment.
    // Freehand samples append in place. Restart on replacement or truncation.
    const start=this.tail && this.length<=points.length && points[this.length-1]===this.tail
      ? Math.max(0,this.length-2) : 0;
    this.length=points.length;
    this.tail=points[this.length-1];
    for(let i=start;i<points.length+(cursor?1:0);i++){
      const p=points[i] ?? cursor!;
      const q=points[i-1] ?? p, r=points[i-2] ?? q;
      const left=Math.max(0,Math.floor((Math.min(p.x,q.x,r.x)*a+e-pad)/64));
      const right=Math.min(columns,Math.ceil((Math.max(p.x,q.x,r.x)*a+e+pad)/64));
      if(right<=left)continue;
      const top=Math.max(0,Math.floor((Math.min(p.y,q.y,r.y)*d+f-pad)/64));
      const end=Math.min(height,Math.ceil((Math.max(p.y,q.y,r.y)*d+f+pad)/64));
      for(let y=top;y<end;y++){
        const row=this.rows.get(y);
        if(!row){ this.rows.set(y,{left,right});this.used+=right-left; }
        else {
          this.used+=Math.max(0,row.left-left)+Math.max(0,right-row.right);
          row.left=Math.min(left,row.left);
          row.right=Math.max(right,row.right);
        }
      }
      if(this.used>=columns*height*.7)return false;
    }
    return this.used>0;
  }

  clip(ctx:CanvasRenderingContext2D) {
    const path=new Path2D();
    for(const [y,row] of this.rows)path.rect(row.left*64,y*64,(row.right-row.left)*64,64);
    ctx.resetTransform();
    ctx.clip(path);
    reportPaint(ctx.canvas,this.used);
  }
}
