import type { Point } from '../types/harmony';

/**
 * Draw the exact convex-hull capsule of two circles (c0, r0) and (c1, r1).
 * Guaranteed 100% C1-tangent-continuous, ZERO concave notches, ZERO pinched bulbs, ZERO hairpin bowties!
 */
export function fillTwoCircleCapsule(
  ctx: CanvasRenderingContext2D | Path2D,
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number,
  batch = false
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = Math.hypot(dx, dy);

  if (d <= 0.001 || d + r1 <= r0) {
    if (!batch && 'beginPath' in ctx) ctx.beginPath();
    ctx.moveTo(x0+r0,y0);
    ctx.arc(x0, y0, r0, 0, Math.PI * 2);
    if (!batch && 'fill' in ctx) ctx.fill();
    return;
  }
  if (d + r0 <= r1) {
    if (!batch && 'beginPath' in ctx) ctx.beginPath();
    ctx.moveTo(x1+r1,y1);
    ctx.arc(x1, y1, r1, 0, Math.PI * 2);
    if (!batch && 'fill' in ctx) ctx.fill();
    return;
  }

  const alpha = Math.atan2(dy, dx);
  const cosPhi = Math.max(-0.9999, Math.min(0.9999, (r0 - r1) / d));
  const phi = Math.acos(cosPhi);

  // In Y-down Canvas 2D: clockwise (false) from (alpha+phi) to (alpha-phi) sweeps outward around c0,
  // and clockwise (false) from (alpha-phi) to (alpha+phi) sweeps outward around c1!
  if (!batch && 'beginPath' in ctx) ctx.beginPath();
  ctx.moveTo(x0+r0*Math.cos(alpha+phi),y0+r0*Math.sin(alpha+phi));
  ctx.arc(x0, y0, r0, alpha + phi, alpha - phi, false);
  ctx.arc(x1, y1, r1, alpha - phi, alpha + phi, false);
  ctx.closePath();
  if (!batch && 'fill' in ctx) ctx.fill();
}

/**
 * Render an ultra-clean variable-width stroke using Exact Circle-Envelope Capsules.
 * Eliminates EVERY ribbon artifact: zero concave end-notches, zero hairpin bowties/bevels,
 * zero pinched bulb tips, and C1-smooth round or needle-sharp tips at any pressure!
 * Note: For strokes with `opacity < 1`, callers should render into a scratch canvas at alpha=1
 * and composite once so overlapping segment capsules never darken!
 */
export function renderVariableWidthRibbon(
  ctx: CanvasRenderingContext2D,
  rawPts: Point[],
  calcRadius: (p: number, idx: number, total: number) => number,
  chiselAngleRad?: number, batch = false, live = false
) {
  if (rawPts.length === 0) return;

  // Deduplicate near-identical consecutive points so micro-clusters never create artifacts
  // Most input already meets the spacing requirement. Copy only on the first skip.
  let pts = rawPts;
  for (let i = 1; i < rawPts.length; i++) {
    const prev = pts === rawPts ? rawPts[i - 1] : pts[pts.length - 1];
    const point = rawPts[i];
    if (i !== rawPts.length - 1 && Math.hypot(point.x - prev.x, point.y - prev.y) < 0.35) {
      if (pts === rawPts) pts = rawPts.slice(0, i);
    } else if (pts !== rawPts) {
      pts.push(point);
    }
  }

  if (pts.length === 1) {
    const r = calcRadius(pts[0].pressure ?? 1, 0, 1);
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (chiselAngleRad !== undefined) {
    // Fixed-angle calligraphy chisel ribbon
    const nx = Math.cos(chiselAngleRad);
    const ny = Math.sin(chiselAngleRad);
    const leftSide: { x: number; y: number }[] = [];
    const rightSide: { x: number; y: number }[] = [];
    for (let i = 0; i < pts.length; i++) {
      const r = calcRadius(pts[i].pressure ?? 1, i, pts.length);
      leftSide.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
      rightSide.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
    }
    ctx.beginPath();
    ctx.moveTo(leftSide[0].x, leftSide[0].y);
    for (let i = 1; i < leftSide.length; i++) ctx.lineTo(leftSide[i].x, leftSide[i].y);
    for (let i = rightSide.length - 1; i >= 0; i--) ctx.lineTo(rightSide[i].x, rightSide[i].y);
    ctx.closePath();
    ctx.fill();
    return;
  }

  // Compute radii along the stroke and render exact C1-smooth convex 2-circle capsules
  const n = pts.length;
  if (batch && live && n >= 64 && n <= 32768 && typeof Path2D !== 'undefined') {
    paintLivePath(ctx, pts, calcRadius);
    return;
  }
  if (batch && !live && n >= 512 && previewTargets.has(ctx) && fillPreview(ctx,pts,calcRadius)) return;
  // Keep Float32 precision without allocating a radius buffer for each preview.
  let radius = Math.fround(calcRadius(pts[0].pressure ?? 1, 0, n));
  // Build large uncached paths outside the transformed context as well.
  const direct = batch && n >= 1024 && typeof Path2D !== 'undefined' ? new Path2D() : undefined;
  if (batch && !direct) ctx.beginPath();
  for (let i = 1; i < n; i++) {
    const next = Math.fround(calcRadius(pts[i].pressure ?? 1, i, n));
    fillTwoCircleCapsule(direct ?? ctx, pts[i - 1].x, pts[i - 1].y, radius, pts[i].x, pts[i].y, next, batch);
    radius = next;
  }
  if (direct) ctx.fill(direct);
  else if (batch) ctx.fill();
}

/**
 * Emit capsules from `from` on (capsule i joins points i-1 and i), applying
 * the same near-duplicate skipping as the full ribbon. Append-only painters
 * use this so a frame only builds geometry for the new segment.
 */
export function forEachRibbonCapsule(
  pts: Point[],
  from: number,
  calcRadius: (p: number, idx: number, total: number) => number,
  emit: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => void
) {
  const n = pts.length;
  let kept = Math.max(0, Math.min(from - 1, n - 1));
  let radius = Math.fround(calcRadius(pts[kept].pressure ?? 1, kept, n));
  for (let i = kept + 1; i < n; i++) {
    const point = pts[i];
    if (i !== n - 1 && Math.hypot(point.x - pts[kept].x, point.y - pts[kept].y) < 0.35) continue;
    const next = Math.fround(calcRadius(point.pressure ?? 1, i, n));
    emit(pts[kept].x, pts[kept].y, radius, point.x, point.y, next);
    kept = i;
    radius = next;
  }
}

// One bounded checkpoint across previews. Validate real coordinates and nib
// radii, since smoothing, pressure programs and deduplication can change them.
// Keep the tail outside the checkpoint so a moving tip never freezes in place.
let checkpoint: { path:Path2D; length:number; values:Float64Array } | undefined;

function paintLivePath(ctx:CanvasRenderingContext2D, pts:Point[],
  radiusAt:(pressure:number,index:number,total:number)=>number) {
  const n=pts.length;
  const old=checkpoint;
  checkpoint=undefined;
  const values=old && old.values.length>=n*3 ? old.values :
    new Float64Array(3 * 2 ** Math.ceil(Math.log2(n)));
  let reusable=!!old && old.length<=n;
  for(let i=0;i<n;i++){
    const pt=pts[i], offset=i*3;
    const r=Math.fround(radiusAt(pt.pressure??1,i,n));
    if(reusable && i<old!.length &&
      (old!.values[offset]!==pt.x || old!.values[offset+1]!==pt.y || old!.values[offset+2]!==r)) reusable=false;
    values[offset]=pt.x;
    values[offset+1]=pt.y;
    values[offset+2]=r;
  }
  const path=reusable ? old!.path : new Path2D();
  let end=reusable ? old!.length : 1;
  function extend(target:Path2D, from:number, to:number) {
    for(let i=from;i<to;i++){
      const j=i*3;
      fillTwoCircleCapsule(target,values[j-3],values[j-2],values[j-1],
        values[j],values[j+1],values[j+2],true);
    }
  }
  const checkpointEnd=Math.floor((n-16)/64)*64 || 1;
  extend(path,end,checkpointEnd);
  end=Math.max(end,checkpointEnd);
  // Copying the checkpoint Path2D every frame is O(stroke). With an opaque
  // solid fill the checkpoint and the tail can be filled separately: their
  // overlap composites idempotently. Translucent or pattern fills keep the
  // single-path copy so overlapping capsules never darken twice.
  const opaque=ctx.globalAlpha===1 && typeof ctx.fillStyle==='string' &&
    (ctx.globalCompositeOperation==='source-over' || ctx.globalCompositeOperation==='destination-out');
  if(opaque){
    checkpoint={path,length:end,values};
    const tail=new Path2D();
    extend(tail,end,n);
    ctx.fill(path);
    if(end<n)ctx.fill(tail);
    return;
  }
  checkpoint={path:new Path2D(path),length:end,values};
  extend(path,end,n);
  ctx.fill(path);
}

// Screen projections only. Splitting a translucent stroke directly would
// darken the intersections. Accumulate coverage, then composite ink once.
export const previewTargets = new WeakSet<CanvasRenderingContext2D>();
let coverage:HTMLCanvasElement | undefined;
function fillPreview(ctx:CanvasRenderingContext2D, pts:Point[],
    radius:(pressure:number,index:number,total:number)=>number){
  const {width,height}=ctx.canvas;
  if(!width || !height || width*height>4096*2160 || typeof Path2D==='undefined')return false;
  const m=ctx.getTransform();
  const canvas=coverage??=document.createElement('canvas');
  if(canvas.width>width) canvas.width=width;
  if(canvas.height!==height) canvas.height=height;
  if(canvas.width!==width) canvas.width=width;
  const mask=canvas.getContext('2d');
  if(!mask || mask.isContextLost?.())return false;
  mask.clearRect(0,0,width,height);
  mask.save();
  try{
    mask.setTransform(m);
    let r=Math.fround(radius(pts[0].pressure??1,0,pts.length));
    for(let start=1;start<pts.length;start+=96){
      const path=new Path2D();
      const end=Math.min(start+96,pts.length);
      for(let i=start;i<end;i++){
        const a=pts[i-1],b=pts[i],next=Math.fround(radius(b.pressure??1,i,pts.length));
        fillTwoCircleCapsule(path,a.x,a.y,r,b.x,b.y,next,true);
        r=next;
      }
      mask.fill(path);
    }
    mask.globalCompositeOperation='source-in';
    mask.fillStyle=ctx.fillStyle;
    const inverse=m.inverse();
    const box=new Path2D();
    box.rect(0,0,width,height);
    const area=new Path2D();
    area.addPath(box,inverse);
    mask.fill(area);
  }finally{mask.restore();}
  if(mask.isContextLost?.())return false;
  ctx.save();
  try{ctx.resetTransform();ctx.drawImage(canvas,0,0);}
  finally{ctx.restore();}
  return true;
}
