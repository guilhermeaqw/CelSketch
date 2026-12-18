import type { Stroke } from '../types/harmony';

import { markClip } from './paintStats';

// Keep previous coverage to erase retreating tips. Each row is one contiguous
// run, so work and storage are bounded by viewport height, not stroke length.
export class TileRuns {
  private rows = new Map<number, {left:number; right:number}>();
  private used = 0;
  private previousCursor: {x:number;y:number}|null = null;

  constructor(private readonly appendOnly = false) {}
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
    const oldCursor = this.previousCursor;
    this.previousCursor = cursor && { x:cursor.x, y:cursor.y };
    if (this.appendOnly && this.length) {
      // A replaced path may have erased pixels anywhere. Rebuild it once.
      if (points[this.length-1] !== this.tail) return false;
      this.rows.clear();
      this.used = 0;
    }
    this.length=points.length;
    this.tail=points[this.length-1];
    for(let i=oldCursor ? start-1 : start;i<points.length+(cursor?1:0);i++){
      // Include the previous stabilizer guide even if the tip retreated.
      const old=i<start;
      const p=old ? oldCursor! : points[i] ?? cursor!;
      const q=old ? points[start] : points[i-1] ?? p;
      const r=old ? points[start+1] ?? q : points[i-2] ?? q;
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
    if (this.used && (!Number.isInteger(a) || !Number.isInteger(d))) {
      const end=Math.max(...this.rows.keys())+1;
      const right=Math.max(...Array.from(this.rows.values(),row=>row.right));
      // CPU Skia rounds fractional samples relative to the clipped image.
      // Anchor both axes and prefer a full pass to a wide partial repaint.
      const left=0;
      this.used=end*(right-left);
      if(this.used>=columns*height*.7)return false;
      for(let i=0;i<end;i++)this.rows.set(i,{left,right});
    }
    return this.used>0;
  }

  // Project screen tiles back onto the adjustment buffer. Include a sampling
  // margin so downscaled edges never sample transparent scratch pixels.
  documentClip({a,d,e,f,b,c}:DOMMatrix) {
    if (b || c || !(a>=0.5 && d>=0.5)) return;
    const path=new Path2D();
    for (const [y,row] of this.rows) {
      const x0=Math.floor((row.left*64-e)/a)-4;
      const y0=Math.floor((y*64-f)/d)-4;
      path.rect(x0,y0,Math.ceil((row.right*64-e)/a)+4-x0,Math.ceil(((y+1)*64-f)/d)+4-y0);
    }
    return path;
  }

  clip(ctx:CanvasRenderingContext2D) {
    const path=new Path2D();
    for(const [y,row] of this.rows)path.rect(row.left*64,y*64,(row.right-row.left)*64,64);
    ctx.resetTransform();
    ctx.clip(path);
    markClip(this.rows,this.used);
  }
}
