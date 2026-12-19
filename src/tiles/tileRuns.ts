import type { Stroke } from '../types/harmony';

import { markClip } from './paintStats.ts';

// Keep previous coverage to erase retreating tips. Each row is one contiguous
// run, so work and storage are bounded by viewport height, not stroke length.
export class TileRuns {
  private rows = new Map<number, {left:number; right:number}>();
  private used = 0;
  private previousCursor: {x:number;y:number}|null = null;

  private readonly appendOnly: boolean;
  constructor(appendOnly = false) { this.appendOnly = appendOnly; }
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
      // CPU Skia rounds fractional samples relative to the clipped image.
      // Anchor the clip's left edge at the origin to keep the sampling
      // phase identical to a full pass: a bounding-box left edge shifts
      // samples by a level at fractional zoom (stageTiles catches this).
      // The vertical span still shrinks to the touched rows, which is
      // where most of the repaint saving lives. Prefer a full pass past
      // 70% coverage.
      let top=Infinity, end=0, right=0;
      const left=0;
      for(const [y,row] of this.rows) {
        if(y<top)top=y;
        if(y+1>end)end=y+1;
        if(row.right>right)right=row.right;
      }
      this.used=(end-top)*(right-left);
      if(this.used>=columns*height*.7)return false;
      for(let i=top;i<end;i++)this.rows.set(i,{left,right});
    }
    return this.used>0;
  }

  // Adjacent equal runs form a single rectangle. A rectangular clip avoids
  // rasterizing a complex mask for every layer in the stack.
  private path(a=1,d=1,e=0,f=0,pad=0) {
    const path=new Path2D();
    for(const [y,row] of this.rows) {
      const matches=(i:number)=>{
        const other=this.rows.get(i);
        return other?.left===row.left && other.right===row.right;
      };
      if(matches(y-1)) continue;
      let end=y+1;
      while(matches(end)) end++;
      const x0=Math.floor((row.left*64-e)/a)-pad;
      const y0=Math.floor((y*64-f)/d)-pad;
      path.rect(x0,y0,Math.ceil((row.right*64-e)/a)+pad-x0,Math.ceil((end*64-f)/d)+pad-y0);
    }
    return path;
  }

  // Include a sampling margin when projecting screen tiles onto the document.
  documentClip({a,d,e,f,b,c}:DOMMatrix) {
    if (b || c || !(a>0 && d>0)) return;
    // Preserve two screen pixels of filter support even below half scale.
    const margin = Math.max(4, Math.ceil(2 / Math.min(a,d)));
    if (!Number.isFinite(margin)) return;
    return this.path(a,d,e,f,margin);
  }

  clip(ctx:CanvasRenderingContext2D) {
    ctx.resetTransform();
    ctx.clip(this.path());
    markClip(this.rows,this.used);
  }
}
