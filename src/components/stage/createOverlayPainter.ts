import type { useStageScene } from './useStageScene';
import type { useStageRulers } from './useStageRulers';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStageSelection } from './useStageSelection';
import type { useStageCrop } from './useStageCrop';
import { drawEllipseRuler } from '../canvas/EllipseRuler';
import { drawStageGuidesAndOverlays } from '../canvas/stageOverlays';
import { type Point, type Stroke, type DrawingLayer } from '../../types/harmony';
import { applyCameraTransformToCtx, getInterpolatedCamera } from '../../utils/cameraUtils';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  ruler: Pick<ReturnType<typeof useStageRulers>, 'ellipseRuler' | 'linePreview' | 'lastLinePoint'>;
  gesture: Pick<
    ReturnType<typeof useStrokeSession>,
    'isDrawing' | 'isPanning' | 'vanishingPoints' | 'enclosePointsRef'
  >;
  transformState: Pick<ReturnType<typeof useStageTransform>, 'transformActive' | 'transformSubMode' | 'transformQuad'>;
  selection: Pick<
    ReturnType<typeof useStageSelection>,
    | 'lassoClosed'
    | 'selectionPolys'
    | 'lassoInverted'
    | 'freeLasso'
    | 'lassoPoints'
    | 'lassoCursor'
    | 'selectionOpModeRef'
  >;
  crop: Pick<ReturnType<typeof useStageCrop>, 'cropRect'>;
};

export function createOverlayPainter(
  { scene, ruler, gesture, transformState, selection, crop }: Inputs,
  {
    ctx,
    isThroughCamera,
    activeCamState,
    draftStroke,
    stabilizerCursor,
    activeCamLayer
  }: {
    ctx: CanvasRenderingContext2D;
    isThroughCamera: boolean;
    activeCamState: ReturnType<typeof getInterpolatedCamera> | null;
    draftStroke: Stroke | null;
    stabilizerCursor: Point | null;
    activeCamLayer: DrawingLayer | null;
  }
) {
  const {
    canvasWidth,
    canvasHeight,
    isPlaying,
    cropMode,
    zoom,
    activeColor,
    gradientToTransparent,
    secondaryColor,
    perspectiveMode,
    activeTool,
    brushOpacity,
    brushSmoothing,
    layers,
    activeLayerId,
    currentFrame,
    totalFrames,
    cameraViewMode,
    cameraGuides,
    infiniteCanvas,
    showCameraFrame,
    showSafeArea,
    encloseMode
  } = scene;
  const { ellipseRuler, linePreview, lastLinePoint } = ruler;
  const { isDrawing, isPanning, vanishingPoints, enclosePointsRef } = gesture;
  const { transformActive, transformSubMode, transformQuad } = transformState;
  const { lassoClosed, selectionPolys, lassoInverted, freeLasso, lassoPoints, lassoCursor, selectionOpModeRef } =
    selection;
  const { cropRect } = crop;

  // Artwork-space overlays (Gradient guide, Symmetry, Perspective, Selection, Stabilizer, Free Transform)
  // Must apply the 2D Camera lens transform too when viewing through the Camera!
  ctx.save();
  if (isThroughCamera && activeCamState) {
    applyCameraTransformToCtx(ctx, activeCamState, canvasWidth, canvasHeight);
  }

  if (!isPlaying) drawEllipseRuler(ctx, ellipseRuler.guide);

  if (!isDrawing && linePreview.current && !isPanning && !transformActive && !cropMode) {
    const a = lastLinePoint(),
      b = linePreview.current;
    if (a) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 / zoom;
      ctx.stroke();
      ctx.strokeStyle = '#25263d';
      ctx.lineWidth = 1 / zoom;
      ctx.setLineDash([5 / zoom, 3 / zoom]);
      ctx.stroke();
      ctx.restore();
    }
  }
  // Live Gradient Tool drag guide line (start -> end handle)
  if (isDrawing && draftStroke && draftStroke.tool === 'gradient' && draftStroke.points.length >= 2) {
    const p0 = draftStroke.points[0];
    const p1 = draftStroke.points[draftStroke.points.length - 1];
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2 / zoom;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 1.2 / zoom;
    ctx.setLineDash([5 / zoom, 4 / zoom]);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [pt, col] of [
      [p0, activeColor],
      [p1, gradientToTransparent ? '#ffffff' : secondaryColor]
    ] as [Point, string][]) {
      ctx.fillStyle = col;
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 1.5 / zoom;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6 / zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawStageGuidesAndOverlays({
    ctx,
    zoom,
    canvasWidth,
    canvasHeight,
    perspectiveMode,
    vanishingPoints,
    lassoClosed,
    selectionPolys,
    lassoInverted,
    lassoPoints: freeLasso.current ?? lassoPoints,
    lassoCursor,
    activeTool,
    brushOpacity,
    activeColor,
    selectionOpMode: selectionOpModeRef.current,
    isDrawing,
    draftStroke,
    stabilizerCursor,
    brushSmoothing,
    transformActive,
    transformSubMode,
    transformQuad,
    cropMode,
    cropRect,
    layers,
    activeLayerId,
    currentFrame,
    totalFrames,
    cameraViewMode,
    isThroughCamera,
    cameraGuides,
    showCameraFrame: !infiniteCanvas && showCameraFrame,
    showSafeArea: !infiniteCanvas && showSafeArea,
    activeCamLayer,
    activeCamState
  });

  // Live Smart Enclose & Fill / Smart Fill Brush overlay (0 React re-renders while dragging!)
  const enclosePts = enclosePointsRef.current;
  if (activeTool === 'enclosefill' && enclosePts.length >= 2) {
    ctx.save();
    if (cameraViewMode && activeCamLayer && activeCamState) {
      applyCameraTransformToCtx(ctx, activeCamState, canvasWidth, canvasHeight);
    }
    ctx.beginPath();
    ctx.moveTo(enclosePts[0].x, enclosePts[0].y);
    for (let i = 1; i < enclosePts.length; i++) {
      ctx.lineTo(enclosePts[i].x, enclosePts[i].y);
    }
    if (encloseMode === 'brush') {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(8, 12 / Math.max(0.15, zoom));
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, 2 / Math.max(0.15, zoom));
      ctx.strokeStyle = '#34d399';
      ctx.stroke();
    } else {
      ctx.closePath();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, 2 / Math.max(0.15, zoom));
      ctx.strokeStyle = '#34d399';
      ctx.setLineDash([6 / Math.max(0.15, zoom), 4 / Math.max(0.15, zoom)]);
      ctx.stroke();
    }
    ctx.restore();
  }
}
