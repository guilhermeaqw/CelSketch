import type { Stroke } from '../../types/harmony';
import { smoothPoints, subdivideCurve } from '../../utils/brushGeometry';
import { symmetryCopies } from '../../utils/symmetry';
import { renderStroke } from '../../utils/canvasRenderer';

// For a constant-radius round eraser the capsule envelope is a round-joined
// polyline. Only use this cheaper rasterization during the live preview.
export function previewRoundEraser(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  if (stroke.tool !== 'eraser' || stroke.preset !== 'sai_pen' || !stroke.smoothEdges ||
      stroke.pressureMapping || stroke.clipPolys?.length || stroke.points.length < 32 ||
      !((stroke.minSizeRatio ?? 0) >= 0.99 || stroke.points.every(p => (p.pressure ?? 1) === 1))) return false;
  const curve = subdivideCurve(smoothPoints(stroke.points, stroke.smoothing ?? 35));
  if (curve.length < 2) return false;
  const path = new Path2D();
  let last = curve[0];
  path.moveTo(last.x, last.y);
  for (let i = 1; i < curve.length; i++) {
    const p = curve[i];
    if (i < curve.length - 1 && Math.hypot(p.x-last.x, p.y-last.y) < 0.35) continue;
    path.lineTo(p.x, p.y);
    last = p;
  }
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = stroke.opacity;
  ctx.strokeStyle = '#000';
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = Math.max((stroke.minSizeRatio ?? 0) >= 0.99 ? 0.8 : 0.7, stroke.size);
  ctx.stroke(path);
  ctx.restore();
  return true;
}

// Each mirrored stroke receives opacity separately on commit. Keep the original
// incremental and reuse renderStroke's bounded scratch for each copy in order.
export function compositeScratchSymmetry(
  target: CanvasRenderingContext2D, scratch: HTMLCanvasElement, draft: Stroke,
  settings: Parameters<typeof symmetryCopies>[1] | null, width: number, height: number,
  layerAlphaLock: boolean | undefined,
  rect?: { x:number; y:number; width:number; height:number }
) {
  target.save();
  target.globalAlpha = draft.opacity;
  target.globalCompositeOperation = draft.tool === 'eraser'
    ? 'destination-out'
    : layerAlphaLock ? 'source-atop' : 'source-over';
  if (draft.preset === 'sai_binary') target.imageSmoothingEnabled = false;
  if (rect && !settings) target.drawImage(scratch, rect.x, rect.y, rect.width, rect.height, rect.x, rect.y, rect.width, rect.height);
  else target.drawImage(scratch, 0, 0);
  target.restore();
  if (settings) {
    for (const copy of symmetryCopies(draft, settings, width, height)) renderStroke(target, copy);
  }
}
