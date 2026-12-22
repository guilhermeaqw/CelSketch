import type { Stroke } from '../types/harmony';
import type { DocRect } from './ribbonSegment';
import { TileRuns } from './tileRuns';

// Sparse dirty union for the pen-up frame: tile rows that only grow
// segment by segment during the stroke, so release clips the recompose
// to the ink staircase instead of the stroke bounding box (the full
// canvas for a diagonal). Past the pen-up coverage ceiling the union is
// dropped and marked saturated; callers stop accumulating and fall back
// to the bounding rectangle, then to a full paint. Storage is bounded
// by viewport height, like TileRuns.
export const PEN_UP_MAX_COVERAGE = .95;
export class SparseDirty extends TileRuns {
  saturated = false;
  private seenLength = 0;
  private seenTail?: Stroke['points'][number];

  invalidate() {
    this.saturated = true;
    this.rows.clear();
    this.used = 0;
  }

  // Grow the sparse union by the segments appended since the last call
  // (all of them on the first call or after a replaced path, so the
  // union always covers old and new ink). Coverage is the capsule of
  // radius pad around the polyline: the same pad the bounding-box
  // pen-up clip uses, without its empty corners. A square pad around
  // each point saturates a canvas diagonal past the 70% refusal; the
  // capsule keeps it a staircase. Rows are never cleared or anchored.
  // The caller inflates stroke.size with the pen-up pad.
  accumulateStroke(stroke:Stroke, cursor:{x:number;y:number}|null,
      matrix:DOMMatrix, canvas:HTMLCanvasElement) {
    if (this.saturated) return false;
    const {a,d,e,f}=matrix;
    if (![stroke.size,a,d,e,f].every(Number.isFinite) || stroke.size <= 0 ||
        (cursor && ![cursor.x,cursor.y].every(Number.isFinite))) {
      this.invalidate();
      return false;
    }
    const pad=(stroke.size*2+8)*Math.max(a,d)+14;
    const columns=Math.ceil(canvas.width/64), height=Math.ceil(canvas.height/64);
    const points=stroke.points;
    const start=this.seenTail && this.seenLength<=points.length && points[this.seenLength-1]===this.seenTail
      ? Math.max(0,this.seenLength-2) : 0;
    this.seenLength=points.length;
    this.seenTail=points[this.seenLength-1];
    // Sample each segment with discs; inflating the radius by the
    // sampling step keeps their union a superset of the true capsule.
    const step=Math.max(24,pad/3);
    const radius=Math.sqrt(pad*pad+(step/2)*(step/2));
    const disc=(cx:number,cy:number)=>{
      const top=Math.max(0,Math.floor((cy-radius)/64));
      const end=Math.min(height,Math.ceil((cy+radius)/64));
      for (let y=top;y<end;y++) {
        const dy=cy<y*64 ? y*64-cy : cy>=(y+1)*64 ? cy-(y+1)*64+1 : 0;
        if (dy>=radius) continue;
        const half=Math.sqrt(radius*radius-dy*dy);
        const left=Math.max(0,Math.floor((cx-half)/64));
        const right=Math.min(columns,Math.ceil((cx+half)/64));
        if (!this.addTiles(left,right,y,y+1,columns,height,PEN_UP_MAX_COVERAGE)) return false;
      }
      return true;
    };
    const segment=(p:{x:number;y:number},q:{x:number;y:number})=>{
      if (![p.x,p.y,q.x,q.y].every(Number.isFinite)) return false;
      const x0=p.x*a+e, y0=p.y*d+f, x1=q.x*a+e, y1=q.y*d+f;
      const samples=Math.max(1,Math.ceil(Math.hypot(x1-x0,y1-y0)/step));
      for (let i=0;i<=samples;i++)
        if (!disc(x0+(x1-x0)*i/samples, y0+(y1-y0)*i/samples)) return false;
      return true;
    };
    if (points.length && start===0 && !segment(points[0],points[0])) {
      this.invalidate();
      return false;
    }
    for (let i=Math.max(1,start);i<points.length;i++) {
      if (!segment(points[i-1],points[i])) { this.invalidate(); return false; }
    }
    // Stabilizer tail: ink can still grow from the last point to the cursor.
    if (cursor && !segment(points[points.length-1] ?? cursor,cursor)) {
      this.invalidate();
      return false;
    }
    return true;
  }

  // Grow the sparse union by one document-space rectangle (a ribbon
  // segment) expanded by the pad as a disc, not a square: the rounded
  // rectangle keeps segment corners from saturating the union.
  accumulateRect(rect:DocRect, size:number, matrix:DOMMatrix, canvas:HTMLCanvasElement) {
    if (this.saturated) return false;
    const {a,d,e,f}=matrix;
    if (![rect.left,rect.top,rect.right,rect.bottom,size,a,d,e,f].every(Number.isFinite) ||
        !(a>0 && d>0)) {
      this.invalidate();
      return false;
    }
    const pad=(size*2+8)*Math.max(a,d)+14;
    const columns=Math.ceil(canvas.width/64), height=Math.ceil(canvas.height/64);
    const x0=rect.left*a+e, x1=rect.right*a+e, y0=rect.top*d+f, y1=rect.bottom*d+f;
    const top=Math.max(0,Math.floor((y0-pad)/64));
    const end=Math.min(height,Math.ceil((y1+pad)/64));
    for (let y=top;y<end;y++) {
      const dy=y1<y*64 ? y*64-y1 : y0>=(y+1)*64 ? y0-(y+1)*64+1 : 0;
      if (dy>=pad) continue;
      const half=Math.sqrt(pad*pad-dy*dy);
      const left=Math.max(0,Math.floor((x0-half)/64));
      const right=Math.min(columns,Math.ceil((x1+half)/64));
      if (!this.addTiles(left,right,y,y+1,columns,height,PEN_UP_MAX_COVERAGE)) {
        this.invalidate();
        return false;
      }
    }
    return true;
  }

  // Grow the union by whole tiles in every direction: the pen-up clip
  // for a spatial post/adjustment stack must also cover the halo ring
  // the deferred pass repaints around the ink. Tile dilation is a
  // superset of growing the capsule radius by the same screen distance.
  // False (union untouched) when the result would pass the ceiling.
  dilateTiles(tiles:number, canvas:HTMLCanvasElement) {
    if (this.saturated || !this.used || !(tiles > 0)) return false;
    const columns=Math.ceil(canvas.width/64), height=Math.ceil(canvas.height/64);
    const rows = new Map<number, {left:number; right:number}>();
    let used = 0;
    for (const [y,row] of this.rows) {
      const left = Math.max(0, row.left - tiles);
      const right = Math.min(columns, row.right + tiles);
      for (let yy = Math.max(0, y - tiles); yy < Math.min(height, y + tiles + 1); yy++) {
        const existing = rows.get(yy);
        if (!existing) { rows.set(yy, { left, right }); used += right - left; }
        else {
          used += Math.max(0, existing.left - left) + Math.max(0, right - existing.right);
          existing.left = Math.min(left, existing.left);
          existing.right = Math.max(right, existing.right);
        }
      }
    }
    if (used >= columns*height*PEN_UP_MAX_COVERAGE) return false;
    this.rows = rows;
    this.used = used;
    return true;
  }

  // Pen-up clip to the sparse union. Refuses when saturated, empty
  // (stroke entirely offscreen) or past the coverage ceiling, leaving
  // the caller on its bounding-box / full-canvas fallback. The ceiling
  // is far above the live clip's 70%: a pen-up recompose clipped to
  // 90% of the screen still beats the full-canvas cliff it replaces,
  // and correctness never depends on the share.
  clipSparse(ctx:CanvasRenderingContext2D, canvas:HTMLCanvasElement) {
    if (this.saturated || !this.used) return false;
    const columns=Math.ceil(canvas.width/64), height=Math.ceil(canvas.height/64);
    if (this.used >= columns*height*PEN_UP_MAX_COVERAGE) return false;
    // Dense staircases can trigger an expensive GPU stencil pass on the
    // first release. Expand small dense footprints to a single scissor.
    // Change the rows too: mask scratch, document clip and display must agree.
    let left=columns, right=0, top=height, end=0;
    for (const [y,row] of this.rows) {
      left=Math.min(left,row.left); right=Math.max(right,row.right);
      top=Math.min(top,y); end=Math.max(end,y+1);
    }
    const box=(right-left)*(end-top);
    if (box>this.used && box<=columns*height*.25 && this.used>=box*.75) {
      for (let y=top;y<end;y++) this.rows.set(y,{left,right});
      this.used=box;
    }
    this.clip(ctx);
    return true;
  }
}
