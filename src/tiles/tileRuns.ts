import type { Stroke } from '../types/harmony';
import type { DocRect } from './ribbonSegment';

import { markClip } from './paintStats.ts';

// Keep previous coverage to erase retreating tips. Each row is one contiguous
// run, so work and storage are bounded by viewport height, not stroke length.
export class TileRuns {
  protected rows = new Map<number, {left:number; right:number}>();
  protected used = 0;
  private previousCursor: {x:number;y:number}|null = null;

  private readonly appendOnly: boolean;
  constructor(appendOnly = false) { this.appendOnly = appendOnly; }
  private length = 0;
  private tail?: Stroke['points'][number];
  // Union one tile box into the rows. False once coverage reaches the
  // refusal threshold: 70% for the live segment clip, higher for the
  // pen-up footprint (PEN_UP_MAX_COVERAGE in sparseDirty).
  protected addTiles(left:number, right:number, top:number, end:number,
      columns:number, height:number, limit = .7) {
    if (right > left) for (let y = top; y < end; y++) {
      const row = this.rows.get(y);
      if (!row) { this.rows.set(y, { left, right }); this.used += right - left; }
      else {
        this.used += Math.max(0, row.left - left) + Math.max(0, right - row.right);
        row.left = Math.min(left, row.left);
        row.right = Math.max(right, row.right);
      }
    }
    return this.used < columns * height * limit;
  }

  include(stroke:Stroke, cursor:{x:number;y:number}|null, matrix:DOMMatrix, canvas:HTMLCanvasElement, halo = 0) {
    const {a,b,c,d,e,f}=matrix;
    if (![a,b,c,d,e,f].every(Number.isFinite) || !((a*d-b*c)!==0)) return false;
    // Full matrix: rotation/flip used to refuse the clip and repaint the
    // whole 2000x2000 canvas every frame. Transform the segment triple and
    // clip to its screen AABB in tiles; pad scales with the larger axis.
    const pad=(stroke.size*2+8+halo)*Math.max(Math.hypot(a,b),Math.hypot(c,d))+14;
    const columns=Math.ceil(canvas.width/64), height=Math.ceil(canvas.height/64);
    const points=stroke.points;
    // Triples cover quadratic bends as well as the straight segment.
    // Freehand samples append in place. Restart on replacement or truncation.
    const start=this.tail && this.length<=points.length && points[this.length-1]===this.tail
      ? Math.max(0,this.length-2) : 0;
    const oldCursor = this.previousCursor;
    this.previousCursor = cursor && { x:cursor.x, y:cursor.y };
    if (this.appendOnly && this.length) {
      // A replaced path may have erased pixels anywhere: refuse the clip
      // for one full frame, but record the new tail so the next frame can
      // clip its segment again instead of rescanning the whole stroke.
      if (points[this.length-1] !== this.tail) {
        this.length = points.length;
        this.tail = points[this.length-1];
        this.rows.clear();
        this.used = 0;
        return false;
      }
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
      const xs=[p,q,r].map(pt=>a*pt.x+c*pt.y+e), ys=[p,q,r].map(pt=>b*pt.x+d*pt.y+f);
      const left=Math.max(0,Math.floor((Math.min(...xs)-pad)/64));
      const right=Math.min(columns,Math.ceil((Math.max(...xs)+pad)/64));
      const top=Math.max(0,Math.floor((Math.min(...ys)-pad)/64));
      const end=Math.min(height,Math.ceil((Math.max(...ys)+pad)/64));
      if(!this.addTiles(left,right,top,end,columns,height)){
        // Refused: caller paints one full frame. Drop the accumulated rows
        // so coverage restarts from that frame instead of staying at 100%
        // for the rest of the stroke; length/tail already record the
        // current segment for the next include.
        this.rows.clear();
        this.used=0;
        return false;
      }
    }
    if (!this.anchorFractional(a, d, columns, height, .7, !!(b||c))) {
      this.rows.clear();
      this.used=0;
      return false;
    }
    return this.used>0;
  }

  // At fractional zoom unify the touched rows into one rectangle anchored
  // at the nearest tile boundary left of the segment. Anchoring at x=0 was
  // pixel-exact but repainted 9.5-45.8% of the screen for a corner segment;
  // a tile-aligned left edge shifts Skia's sampling phase by at most
  // 3/255 inside the region (stageTiles test bounds value and count),
  // invisible in the live preview and erased by the next full paint.
  // Prefer a full pass past 70% coverage.
  private anchorFractional(a:number, d:number, columns:number, height:number, limit = .7, rotated = false) {
    if (!this.used || (!rotated && Number.isInteger(a) && Number.isInteger(d))) return true;
    let top=Infinity, end=0, left=Infinity, right=0;
    for(const [y,row] of this.rows) {
      if(y<top)top=y;
      if(y+1>end)end=y+1;
      if(row.left<left)left=row.left;
      if(row.right>right)right=row.right;
    }
    this.used=(end-top)*(right-left);
    if(this.used>=columns*height*limit)return false;
    for(let i=top;i<end;i++)this.rows.set(i,{left,right});
    return true;
  }

  // Clip to one document-space rectangle: the changed segment of a ribbon
  // stroke plus its old tail. Rows are rebuilt from scratch every frame, so
  // coverage never accumulates over a long wandering stroke. The pad matches
  // include(): nib radius, antialiasing and the overlay guide ring.
  includeRect(rect:DocRect, size:number, matrix:DOMMatrix, canvas:HTMLCanvasElement, limit = .7) {
    const {a,b,c,d,e,f}=matrix;
    if (![rect.left,rect.top,rect.right,rect.bottom,size,a,b,c,d,e,f].every(Number.isFinite) || !((a*d-b*c)!==0))
      return false;
    const pad=(size*2+8)*Math.max(Math.hypot(a,b),Math.hypot(c,d))+14;
    const columns=Math.ceil(canvas.width/64), height=Math.ceil(canvas.height/64);
    this.rows.clear();
    this.used=0;
    const corners=[[rect.left,rect.top],[rect.right,rect.top],[rect.left,rect.bottom],[rect.right,rect.bottom]];
    const xs=corners.map(([x,y])=>a*x+c*y+e), ys=corners.map(([x,y])=>b*x+d*y+f);
    const left=Math.max(0,Math.floor((Math.min(...xs)-pad)/64));
    const right=Math.min(columns,Math.ceil((Math.max(...xs)+pad)/64));
    const top=Math.max(0,Math.floor((Math.min(...ys)-pad)/64));
    const end=Math.min(height,Math.ceil((Math.max(...ys)+pad)/64));
    if (right<=left || end<=top) return false;
    for(let y=top;y<end;y++)this.rows.set(y,{left,right});
    this.used=(right-left)*(end-top);
    if(this.used>=columns*height*limit)return false;
    return this.anchorFractional(a,d,columns,height,limit,!!(b||c));
  }

  // Adjacent equal runs form a single rectangle. A rectangular clip avoids
  // rasterizing a complex mask for every layer in the stack.
  private path(a=1,d=1,e=0,f=0) {
    const path=new Path2D();
    for(const [y,row] of this.rows) {
      const matches=(i:number)=>{
        const other=this.rows.get(i);
        return other?.left===row.left && other.right===row.right;
      };
      if(matches(y-1)) continue;
      let end=y+1;
      while(matches(end)) end++;
      path.rect((row.left*64-e)/a,(y*64-f)/d,
        (row.right-row.left)*64/a,(end-y)*64/d);
    }
    return path;
  }

  // Project the screen tiles onto the document with edges exactly on the
  // screen clip's edges. A margin rounded out to whole document pixels put
  // the clip bounds at a fractional device offset, which shifted Skia's
  // sampling by a level inside the region at fractional zoom once the
  // region started moving with the segment. The screen clip's own pad
  // already keeps changed ink far from the edge, so no margin is needed
  // for filter support.
  documentClip({a,d,e,f,b,c}:DOMMatrix) {
    if (![a,b,c,d,e,f].every(Number.isFinite)) return;
    const det=a*d-b*c;
    if (!det) return;
    if (!b && !c) return a>0 && d>0 ? this.path(a,d,e,f) : undefined;
    // Rotated/flipped: inverse-transform each tile run's screen corners
    // into a document polygon. Superset of the changed ink, same pad.
    const path=new Path2D();
    for(const [y,row] of this.rows) {
      const corners=[[row.left*64,y*64],[row.right*64,y*64],[row.right*64,(y+1)*64],[row.left*64,(y+1)*64]];
      corners.forEach(([sx,sy],i)=>{
        const x=(d*(sx-e)-c*(sy-f))/det, yy=(-b*(sx-e)+a*(sy-f))/det;
        if (i===0) path.moveTo(x,yy); else path.lineTo(x,yy);
      });
      path.closePath();
    }
    return path;
  }

  // Bounding rectangle of the dirty tiles in document coordinates, for
  // mask/clip-group scratch surfaces that only need the changed region.
  // Edges match documentClip exactly; callers clamp to the canvas.
  documentRect({a,d,e,f,b,c}:DOMMatrix, width:number, height:number) {
    if (![a,b,c,d,e,f].every(Number.isFinite) || !this.used) return;
    const det=a*d-b*c;
    if (!det) return;
    if (b || c) {
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      for(const [y,row] of this.rows) {
        for(const [sx,sy] of [[row.left*64,y*64],[row.right*64,y*64],[row.left*64,(y+1)*64],[row.right*64,(y+1)*64]]) {
          const x=(d*(sx-e)-c*(sy-f))/det, yy=(-b*(sx-e)+a*(sy-f))/det;
          minX=Math.min(minX,x); maxX=Math.max(maxX,x);
          minY=Math.min(minY,yy); maxY=Math.max(maxY,yy);
        }
      }
      const x=Math.max(0,Math.floor(minX)), y=Math.max(0,Math.floor(minY));
      const rightPx=Math.min(width,Math.ceil(maxX)), bottomPx=Math.min(height,Math.ceil(maxY));
      if (rightPx<=x || bottomPx<=y) return;
      return { x, y, width:rightPx-x, height:bottomPx-y };
    }
    if (!(a>0 && d>0)) return;
    let top=Infinity, end=0, left=Infinity, right=0;
    for(const [y,row] of this.rows) {
      if(y<top)top=y;
      if(y+1>end)end=y+1;
      if(row.left<left)left=row.left;
      if(row.right>right)right=row.right;
    }
    const x=Math.max(0,Math.floor((left*64-e)/a)), y=Math.max(0,Math.floor((top*64-f)/d));
    const rightPx=Math.min(width,Math.ceil((right*64-e)/a));
    const bottomPx=Math.min(height,Math.ceil((end*64-f)/d));
    if (rightPx<=x || bottomPx<=y) return;
    return { x, y, width:rightPx-x, height:bottomPx-y };
  }

  clip(ctx:CanvasRenderingContext2D) {
    ctx.resetTransform();
    ctx.clip(this.path());
    markClip(this.rows,this.used);
  }
}
