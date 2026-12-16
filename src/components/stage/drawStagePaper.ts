import { drawTransparency } from '../../utils/canvasPaper';
import type { useStageScene } from './useStageScene';

type PaperView = Pick<
  ReturnType<typeof useStageScene>,
  | 'zoom'
  | 'panX'
  | 'panY'
  | 'rotation'
  | 'infiniteCanvas'
  | 'transparentPaper'
  | 'paperAlpha'
  | 'flipX'
  | 'canvasWidth'
  | 'canvasHeight'
  | 'showGrid'
>;

// The caller owns save/restore. Leave the context in world space for composition.
export function drawStagePaper(
  ctx: CanvasRenderingContext2D,
  scene: PaperView,
  rect: Pick<DOMRect, 'width' | 'height'>,
  dpr: number,
  snapshot: boolean
) {
  const safeZoom = Number.isFinite(scene.zoom) && scene.zoom > 0 ? scene.zoom : 0.55;
  const safePanX = Number.isFinite(scene.panX) ? scene.panX : 0;
  const safePanY = Number.isFinite(scene.panY) ? scene.panY : 0;
  const safeRot = Number.isFinite(scene.rotation) ? scene.rotation : 0;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = safeZoom * dpr < 1 ? 'high' : 'low';
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';

  // Outer dark workspace backdrop
  ctx.fillStyle = scene.infiniteCanvas ? '#ffffff' : '#141417';
  if (scene.infiniteCanvas && scene.transparentPaper) {
    if (!snapshot) drawTransparency(ctx, rect.width, rect.height);
    ctx.fillStyle = 'rgba(255,255,255,' + scene.paperAlpha + ')';
    ctx.fillRect(0, 0, rect.width, rect.height);
  } else ctx.fillRect(0, 0, rect.width, rect.height);

  // Transform into camera stage space
  ctx.translate(rect.width / 2 + safePanX, rect.height / 2 + safePanY);
  ctx.rotate((safeRot * Math.PI) / 180);
  ctx.scale(scene.flipX ? -safeZoom : safeZoom, safeZoom);
  ctx.translate(-scene.canvasWidth / 2, -scene.canvasHeight / 2);

  // Draw the finite page and its shadow.
  if (!scene.infiniteCanvas) {
    const shadowOffset = Math.max(2, 6 / scene.zoom);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.fillRect(shadowOffset, shadowOffset, scene.canvasWidth, scene.canvasHeight);
    ctx.fillStyle = '#ffffff';
    if (scene.transparentPaper) drawTransparency(ctx, scene.canvasWidth, scene.canvasHeight);
    ctx.fillStyle = 'rgba(255,255,255,' + scene.paperAlpha + ')';
    ctx.fillRect(0, 0, scene.canvasWidth, scene.canvasHeight);
  }
  // 12-Field Animation Grid
  if (scene.showGrid && !snapshot) {
    ctx.save();
    ctx.strokeStyle = 'rgba(58, 134, 255, 0.18)';
    ctx.lineWidth = 1 / scene.zoom;
    const cols = 12;
    const rows = 12;
    const stepX = scene.canvasWidth / cols;
    const stepY = scene.canvasHeight / rows;
    for (let i = 0; i <= cols; i++) {
      ctx.beginPath();
      ctx.moveTo(i * stepX, 0);
      ctx.lineTo(i * stepX, scene.canvasHeight);
      ctx.stroke();
    }
    for (let j = 0; j <= rows; j++) {
      ctx.beginPath();
      ctx.moveTo(0, j * stepY);
      ctx.lineTo(scene.canvasWidth, j * stepY);
      ctx.stroke();
    }
    // Center crosshair
    ctx.strokeStyle = 'rgba(58, 134, 255, 0.45)';
    ctx.beginPath();
    ctx.moveTo(scene.canvasWidth / 2, 0);
    ctx.lineTo(scene.canvasWidth / 2, scene.canvasHeight);
    ctx.moveTo(0, scene.canvasHeight / 2);
    ctx.lineTo(scene.canvasWidth, scene.canvasHeight / 2);
    ctx.stroke();
    ctx.restore();
  }
}
