import type { Stroke, SymmetrySettings } from '../types/harmony';
import { canAppendRibbon } from '../tiles/eligibility';
import { getSketchScratch } from './brushSurfaces';
import { makeRibbonRadius } from './paintBrush';
import { visitSymmetry } from './symmetry';
import { SymmetryCurve, type Coverage } from './symmetryCurve';
import { renderVariableWidthRibbon } from './variableRibbon';

type Session = {
  key: string;
  points: Stroke['points'];
  count: number;
  tail: Stroke['points'][number];
  sectors: SymmetryCurve[];
};

// The mutable draft owns these paths. Committed strokes and the persistent
// layer canvas must not keep all sectors alive after pen-up.
const sessions = new WeakMap<Stroke, Session>();

export function paintSymmetryRibbons(ctx: CanvasRenderingContext2D, draft: Stroke, stroke: Stroke,
  settings: SymmetrySettings, width: number, height: number, matrix?: DOMMatrix) {
  const points = stroke.points;
  if (!canAppendRibbon(stroke) || stroke.pressureMapping || points.length < 64 ||
      typeof Path2D === 'undefined' ||
      (matrix && Math.max(Math.hypot(matrix.a,matrix.b), Math.hypot(matrix.c,matrix.d)) < .2)) return false;

  const key = [settings.mode, settings.sectors, settings.x, settings.y, width, height,
    stroke.id, stroke.size, stroke.minSizeRatio, stroke.smoothing, stroke.preset].join(':');
  const old = sessions.get(draft);
  const sectors = old && old.key === key && old.points === points && old.count <= points.length &&
    points[old.count-1] === old.tail ? old.sectors : [];
  let index = 0;
  const frames: Coverage[] = [];
  visitSymmetry(settings, width, height, transform => {
    const sector = sectors[index++] ??= new SymmetryCurve();
    frames.push(sector.update(stroke, transform));
  });
  sessions.set(draft, { key, points, count: points.length, tail: points[points.length-1], sectors });
  // The viewport renderer clips unusually long strokes into visible runs.
  if (matrix && sectors.some(s => s.long)) return false;

  ctx.save();
  try {
    if (matrix) ctx.setTransform(matrix);
    ctx.globalAlpha = stroke.opacity;
    ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out'
      : stroke.alphaLock ? 'source-atop' : 'source-over';
    ctx.fillStyle = stroke.tool === 'eraser' ? '#000000' : stroke.color;
    for (const frame of frames) paintSector(ctx, stroke, frame);
  } finally {
    ctx.restore();
  }
  return true;
}

function paintSector(ctx: CanvasRenderingContext2D, stroke: Stroke, frame: Coverage) {
  function fill(target: CanvasRenderingContext2D) {
    if (frame.short.length) {
      renderVariableWidthRibbon(target, frame.short, makeRibbonRadius(stroke, frame.short), undefined, true);
    } else target.fill(frame.path);
  }

  // Match paintBrush's single-opacity scratch, including integer origin
  // and dimensions. A separate composite per sector preserves crossings.
  if (stroke.tool !== 'eraser' && stroke.opacity < .99) {
    const pad = Math.ceil(stroke.size) + 6;
    const x = Math.floor(frame.left-pad);
    const y = Math.floor(frame.top-pad);
    const w = Math.max(4, Math.ceil(frame.right-frame.left+pad*2));
    const h = Math.max(4, Math.ceil(frame.bottom-frame.top+pad*2));
    if (w <= 3072 && h <= 3072) {
      const scratch = getSketchScratch(w,h);
      const target = scratch.ctx;
      target.clearRect(0,0,w,h);
      target.save();
      try {
        target.translate(-x,-y);
        target.fillStyle = stroke.color;
        target.globalAlpha = 1;
        fill(target);
      } finally {
        target.restore();
      }
      ctx.drawImage(scratch.canvas,0,0,w,h,x,y,w,h);
      return;
    }
  }
  fill(ctx);
}
