import type { StageOverlayParams } from './stageOverlayTypes';

type PerspectiveGuidesParams = Pick<StageOverlayParams,
  'ctx' | 'zoom' | 'canvasWidth' | 'canvasHeight' | 'perspectiveMode' | 'vanishingPoints'
>;

export function drawPerspectiveGuides({
  ctx, zoom, canvasWidth, canvasHeight, perspectiveMode, vanishingPoints
}: PerspectiveGuidesParams): void {
  // Perspective Ruler Guides (1P / 2P / 3P / Fisheye 5-Point) with Draggable Vanishing Points
  if (perspectiveMode > 0) {
    ctx.save();
    ctx.setLineDash([]);
    const origin = vanishingPoints[0];
    const fisheye = perspectiveMode === 4;
    const activeVps = vanishingPoints.slice(0, fisheye ? 1 : perspectiveMode);
    const colors = ['#00d2ff', '#ff64c8', '#ffc832'];
    const radius = Math.min(canvasWidth, canvasHeight) * 0.46;
    const reach = Math.hypot(canvasWidth, canvasHeight) +
      Math.hypot(ctx.canvas.width, ctx.canvas.height) / zoom;

    if (fisheye) {
      const { x: cx, y: cy } = origin;
      ctx.strokeStyle = 'rgba(0, 210, 255, 0.55)';
      ctx.lineWidth = 1.5 / zoom;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx, cy + radius);
      ctx.stroke();

      // Curved horizontal & vertical fisheye grid arcs
      ctx.strokeStyle = 'rgba(0, 210, 255, 0.30)';
      ctx.lineWidth = 1 / zoom;
      for (const frac of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) {
        // Horizontal bowed arcs
        ctx.beginPath();
        ctx.moveTo(cx - radius, cy);
        ctx.quadraticCurveTo(cx, cy + radius * frac * 1.4, cx + radius, cy);
        ctx.stroke();
        // Vertical bowed arcs
        ctx.beginPath();
        ctx.moveTo(cx, cy - radius);
        ctx.quadraticCurveTo(cx + radius * frac * 1.4, cy, cx, cy + radius);
        ctx.stroke();
      }
    } else {
      ctx.save();
      ctx.globalAlpha *= 0.35;
      ctx.lineWidth = 1 / zoom;
      activeVps.forEach((vp, idx) => {
        const length = reach + Math.hypot(vp.x, vp.y);
        ctx.strokeStyle = colors[idx];
        ctx.beginPath();
        for (let r = 0; r < 24; r++) {
          const angle = r * Math.PI / 12;
          ctx.moveTo(vp.x, vp.y);
          ctx.lineTo(vp.x + Math.cos(angle) * length, vp.y + Math.sin(angle) * length);
        }
        ctx.stroke();
      });
      ctx.restore();
    }

    // VP3 controls verticals. Only VP1 and VP2 define the horizon.
    const second = activeVps[1];
    const dx = second ? second.x - origin.x : 0;
    const dy = second ? second.y - origin.y : 0;
    const distance = Math.hypot(dx, dy);
    const extent = fisheye ? radius : reach + Math.hypot(origin.x, origin.y);
    const hx = distance ? extent * dx / distance : extent;
    const hy = distance ? extent * dy / distance : 0;

    // Draw above the grid, with a dark edge for light artwork.
    ctx.beginPath();
    ctx.moveTo(origin.x - hx, origin.y - hy);
    ctx.lineTo(origin.x + hx, origin.y + hy);
    ctx.strokeStyle = 'rgba(8, 24, 42, 0.68)';
    ctx.lineWidth = 3.5 / zoom;
    ctx.stroke();
    ctx.strokeStyle = '#54e4ff';
    ctx.lineWidth = 1.5 / zoom;
    ctx.stroke();

    activeVps.forEach((vp, idx) => {
      ctx.fillStyle = colors[idx];
      ctx.beginPath();
      ctx.arc(vp.x, vp.y, 7 / zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5 / zoom;
      ctx.stroke();
    });
    ctx.restore();
  }

}
