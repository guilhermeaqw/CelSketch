import { traceSelectionPath } from '../../utils/selectionUtils';
import type { StageOverlayParams } from './stageOverlayTypes';

type SelectionOverlayParams = Pick<StageOverlayParams,
  'ctx' | 'zoom' | 'canvasWidth' | 'canvasHeight' | 'lassoClosed' | 'selectionPolys' |
  'lassoInverted' | 'lassoPoints' | 'lassoCursor' | 'activeTool' | 'brushOpacity' | 'activeColor' |
  'selectionOpMode'
>;

export function drawSelectionOverlay({
  ctx, zoom, canvasWidth, canvasHeight, lassoClosed, selectionPolys, lassoInverted,
  lassoPoints, lassoCursor, activeTool, brushOpacity, activeColor, selectionOpMode
}: SelectionOverlayParams): void {
  // Lasso Selection Overlay (Photoshop-style marching ants — supports multi-island Shift=Add, Alt=Subtract & inverted!)
  if (lassoClosed && selectionPolys.length > 0) {
    ctx.save();
    traceSelectionPath(ctx, selectionPolys, lassoInverted, canvasWidth, canvasHeight);
    ctx.fillStyle = 'rgba(58, 134, 255, 0.11)';
    ctx.fill('evenodd');

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5 / zoom;
    ctx.setLineDash([]);
    ctx.stroke();

    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 1.5 / zoom;
    ctx.setLineDash([6 / zoom, 5 / zoom]);
    ctx.stroke();
    ctx.restore();
  }

  // In-progress draft selection contour (shown alongside existing selection when Shift=Add or Alt=Subtract!)
  if (lassoPoints.length > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(lassoPoints[0].x, lassoPoints[0].y);
    for (let i = 1; i < lassoPoints.length; i++) {
      ctx.lineTo(lassoPoints[i].x, lassoPoints[i].y);
    }
    if (lassoCursor) {
      ctx.lineTo(lassoCursor.x, lassoCursor.y);
      if (activeTool === 'polylassofill' && lassoPoints.length >= 2) {
        ctx.save();
        ctx.closePath();
        ctx.globalAlpha = Math.min(0.45, brushOpacity * 0.45);
        ctx.fillStyle = activeColor;
        ctx.fill();
        ctx.restore();
      }
    }

    const opMode = selectionOpMode;
    ctx.strokeStyle = opMode === 'add' ? '#4ade80' : opMode === 'subtract' ? '#f87171' : '#ffffff';
    ctx.lineWidth = 1.6 / zoom;
    ctx.setLineDash([]);
    ctx.stroke();

    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 1.5 / zoom;
    ctx.setLineDash([6 / zoom, 5 / zoom]);
    ctx.stroke();

    if (activeTool === 'polylasso' || activeTool === 'polylassofill' || lassoPoints.length < 30) {
      ctx.fillStyle = opMode === 'add' ? '#22c55e' : opMode === 'subtract' ? '#ef4444' : '#3a86ff';
      for (const p of lassoPoints) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

}
