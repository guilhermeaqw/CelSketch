import { shapePaths } from './shapePaths';
import { pointRotation } from './symmetry';
import { isSmudge } from './brushCatalog';
import { Stroke } from '../types/harmony';
import { traceSelectionPath } from './selectionUtils';
import { hexToRgbaZero } from './brushSurfaces';
import { paintImageStroke } from './imageStroke';
import { paintBrush } from './paintBrush';

export function renderStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  tintColor?: string,
  opacityMultiplier = 1,
  liveInk = false
) {
  paintStroke(ctx, stroke, tintColor, opacityMultiplier, false,liveInk);
}

function paintStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  tintColor: string | undefined,
  opacityMultiplier: number,
  exactPath: boolean,
  liveInk = false
) {
  if (stroke.points.length === 0 && stroke.tool !== 'image') return;

  ctx.save();
  try {
  // Clip stroke strictly inside active selection polygon(s) if drawn while a selection was active!
  const smudge = !stroke.pressureMapping?.stamp && isSmudge(stroke.preset) && (stroke.tool === 'brush' || stroke.tool === 'pencil');
  if (!smudge && stroke.clipPolys && stroke.clipPolys.length > 0) {
    const cw = ctx.canvas?.width || 10000;
    const ch = ctx.canvas?.height || 10000;
    traceSelectionPath(ctx, stroke.clipPolys, Boolean(stroke.clipInverted), cw, ch);
    ctx.clip('evenodd');
  }
  ctx.globalAlpha = stroke.opacity * opacityMultiplier;

  const activeColor = tintColor || stroke.color;

  if (stroke.tool === 'eraser' || stroke.tool === 'erase_poly') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
  } else {
    ctx.globalCompositeOperation = stroke.alphaLock ? 'source-atop' : 'source-over';
    ctx.strokeStyle = activeColor;
    ctx.fillStyle = activeColor;
  }

  ctx.lineWidth = stroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const pts = stroke.points;

  if (stroke.tool === 'brush' || stroke.tool === 'pencil' || stroke.tool === 'eraser') {
    paintBrush(ctx,stroke,activeColor,opacityMultiplier,exactPath,liveInk);

  } else if (pts.length >= 2 && (
    stroke.tool === 'line' || stroke.tool === 'rectangle' || stroke.tool === 'ellipse' ||
    stroke.tool === 'polygon' || stroke.tool === 'star' || stroke.tool === 'arrow'
  )) {
    let { outlines, fill } = shapePaths(stroke);
    if (stroke.shapeRotationRad && Number.isFinite(stroke.shapeRotationRad)) {
      // Rotate geometry in artwork space so clipping and brush sampling stay aligned.
      const a = pts[0], b = pts[pts.length - 1];
      const rotate = pointRotation((a.x + b.x) / 2, (a.y + b.y) / 2, stroke.shapeRotationRad);
      outlines = outlines.map(path => path.map(rotate));
      fill = fill?.map(rotate);
    }
    for (const points of outlines) {
      // Selection clipping is already active. Paint with the stored preset so a
      // later brush change cannot change replay, onion skin or exported frames.
      paintStroke(ctx, {
        ...stroke, tool: 'brush', points, smoothing: 0,
        clipPolys: isSmudge(stroke.preset) ? stroke.clipPolys : undefined
      }, tintColor, opacityMultiplier, true);
    }
    if (fill?.length) {
      ctx.beginPath();
      ctx.moveTo(fill[0].x, fill[0].y);
      for (let i = 1; i < fill.length; i++) ctx.lineTo(fill[i].x, fill[i].y);
      ctx.closePath();
      ctx.fill();
    }
  } else if (stroke.tool === 'image' && stroke.imageDataUrl) {
      paintImageStroke(ctx, stroke, tintColor);

  } else if (stroke.tool === 'text' && stroke.text && pts.length >= 1) {
    const fSize = stroke.fontSize || 48;
    const fWeight = stroke.fontBold ? 'bold' : 'normal';
    const fStyle = stroke.fontItalic ? 'italic' : 'normal';
    const fFamily = stroke.fontFamily || 'Segoe UI';
    ctx.font = `${fStyle} ${fWeight} ${fSize}px "${fFamily}", sans-serif`;
    ctx.textBaseline = 'top';
    const lines = stroke.text.split(/\r?\n/);
    const lineHeight = fSize * 1.2;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], pts[0].x, pts[0].y + i * lineHeight);
    }
  } else if (stroke.tool === 'gradient' && pts.length >= 2) {
    const p0 = pts[0];
    const p1 = pts[pts.length - 1];
    const cw = ctx.canvas?.width || 4096;
    const ch = ctx.canvas?.height || 4096;
    const dist = Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    const grad =
      stroke.gradientMode === 'radial'
        ? ctx.createRadialGradient(p0.x, p0.y, 0, p0.x, p0.y, dist)
        : ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
    grad.addColorStop(0, activeColor);
    if (stroke.gradientToTransparent || tintColor) {
      grad.addColorStop(1, hexToRgbaZero(activeColor));
    } else {
      grad.addColorStop(1, stroke.secondaryColor || '#ffffff');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);
  } else if ((stroke.tool === 'fill' || stroke.tool === 'erase_poly') && pts.length >= 3) {
    const allPolys = stroke.extraPolys && stroke.extraPolys.length > 0 ? [pts, ...stroke.extraPolys] : [pts];
    ctx.beginPath();
    if (stroke.inverted) {
      ctx.rect(-10000, -10000, 20000, 20000);
    }
    for (const poly of allPolys) {
      if (poly.length < 3) continue;
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) {
        ctx.lineTo(poly[i].x, poly[i].y);
      }
      ctx.closePath();
    }
    ctx.fill(stroke.inverted || allPolys.length > 1 ? 'evenodd' : 'nonzero');
  } else if (stroke.tool === 'fill' && pts.length >= 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, stroke.size * 6, 0, Math.PI * 2);
    ctx.fill();
  }

  } finally {
    ctx.restore();
  }
}
