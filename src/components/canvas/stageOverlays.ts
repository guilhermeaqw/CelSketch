import { drawPerspectiveGuides } from './drawPerspectiveGuides';
import { drawSelectionOverlay } from './drawSelectionOverlay';
import { drawCameraOverlay } from './drawCameraOverlay';
import type { StageOverlayParams } from './stageOverlayTypes';

export type { StageOverlayParams } from './stageOverlayTypes';

export function drawStageGuidesAndOverlays(params: StageOverlayParams): void {
  const {
    ctx, zoom, isDrawing, draftStroke, stabilizerCursor, brushSmoothing, transformActive,
    transformSubMode, transformQuad, cropMode, cropRect
  } = params;

  drawPerspectiveGuides(params);
  drawSelectionOverlay(params);

  // Photoshop-style Stabilizer pulled-string guide line
  if (isDrawing && draftStroke && stabilizerCursor && brushSmoothing > 0 && draftStroke.points.length > 0) {
    const tip = draftStroke.points[draftStroke.points.length - 1];
    ctx.save();
    ctx.strokeStyle = 'rgba(58, 134, 255, 0.85)';
    ctx.lineWidth = 1.2 / zoom;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(stabilizerCursor.x, stabilizerCursor.y);
    ctx.stroke();

    ctx.fillStyle = '#3a86ff';
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 2.5 / zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Free Transform Bounding Quad (Ctrl+T)
  if (transformActive && transformQuad) {
    const { tl, tr, br, bl } = transformQuad;
    const cx = (tl.x + tr.x + br.x + bl.x) / 4;
    const cy = (tl.y + tr.y + br.y + bl.y) / 4;

    ctx.save();
    ctx.strokeStyle = '#3a86ff';
    ctx.lineWidth = 1.5 / zoom;
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.lineTo(br.x, br.y);
    ctx.lineTo(bl.x, bl.y);
    ctx.closePath();
    ctx.stroke();

    // Center Pivot Crosshair (⊕)
    const pr = 6 / zoom;
    ctx.strokeStyle = '#3a86ff';
    ctx.lineWidth = 1.2 / zoom;
    ctx.beginPath();
    ctx.arc(cx, cy, pr, 0, Math.PI * 2);
    ctx.moveTo(cx - pr * 1.6, cy);
    ctx.lineTo(cx + pr * 1.6, cy);
    ctx.moveTo(cx, cy - pr * 1.6);
    ctx.lineTo(cx, cy + pr * 1.6);
    ctx.stroke();

    // 8 Crisp Handles (4 Corners + 4 Edge Midpoints)
    const hs = 8 / zoom;
    const edgeMids = [
      { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 },
      { x: (tr.x + br.x) / 2, y: (tr.y + br.y) / 2 },
      { x: (br.x + bl.x) / 2, y: (br.y + bl.y) / 2 },
      { x: (bl.x + tl.x) / 2, y: (bl.y + tl.y) / 2 }
    ];
    for (const hPt of [tl, tr, br, bl, ...edgeMids]) {
      ctx.fillStyle = transformSubMode === 'perspective' ? '#f59e0b' : '#ffffff';
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 1.5 / zoom;
      ctx.fillRect(hPt.x - hs / 2, hPt.y - hs / 2, hs, hs);
      ctx.strokeRect(hPt.x - hs / 2, hPt.y - hs / 2, hs, hs);
    }
    ctx.restore();
  }

  // End artwork-space overlays camera transform wrapper
  ctx.restore();

  // Canvas Crop / Resize Overlay (C key — Clip Studio style)
  if (cropMode) {
    ctx.save();
    const cw = cropRect.right - cropRect.left;
    const ch = cropRect.bottom - cropRect.top;

    // Darken everything outside the crop rectangle using evenodd fill
    ctx.fillStyle = 'rgba(0, 0, 0, 0.68)';
    ctx.beginPath();
    ctx.rect(-10000, -10000, 20000, 20000);
    ctx.rect(cropRect.left, cropRect.top, cw, ch);
    ctx.fill('evenodd');

    // Subtle translucent dark-gray fill for newly expanded areas outside original canvas
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5 / zoom;
    ctx.strokeRect(cropRect.left, cropRect.top, cw, ch);

    // Center crosshair '+'
    const cx = cropRect.left + cw / 2;
    const cy = cropRect.top + ch / 2;
    const cross = 6 / zoom;
    ctx.strokeStyle = '#888888';
    ctx.lineWidth = 1 / zoom;
    ctx.beginPath();
    ctx.moveTo(cx - cross, cy);
    ctx.lineTo(cx + cross, cy);
    ctx.moveTo(cx, cy - cross);
    ctx.lineTo(cx, cy + cross);
    ctx.stroke();

    // 8 White Square Handles
    const hs = 8 / zoom;
    const handleCoords = [
      [cropRect.left, cropRect.top],
      [cx, cropRect.top],
      [cropRect.right, cropRect.top],
      [cropRect.right, cy],
      [cropRect.right, cropRect.bottom],
      [cx, cropRect.bottom],
      [cropRect.left, cropRect.bottom],
      [cropRect.left, cy]
    ];
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#222222';
    ctx.lineWidth = 1 / zoom;
    for (const [hx, hy] of handleCoords) {
      ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
      ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
    }
    ctx.restore();
  }

  drawCameraOverlay(params);
}
