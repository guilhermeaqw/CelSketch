import type { DrawingLayer, Point, Stroke, ToolId } from '../../types/harmony';

export interface StageOverlayParams {
  ctx: CanvasRenderingContext2D;
  zoom: number;
  canvasWidth: number;
  canvasHeight: number;
  perspectiveMode: 0 | 1 | 2 | 3 | 4;
  vanishingPoints: Point[];
  lassoClosed: boolean;
  selectionPolys: Point[][];
  lassoInverted: boolean;
  lassoPoints: Point[];
  lassoCursor: Point | null;
  activeTool: ToolId;
  brushOpacity: number;
  activeColor: string;
  selectionOpMode: 'replace' | 'add' | 'subtract';
  isDrawing: boolean;
  draftStroke: Stroke | null;
  stabilizerCursor: Point | null;
  brushSmoothing: number;
  transformActive: boolean;
  transformSubMode: 'scale' | 'perspective';
  transformQuad: { tl: Point; tr: Point; br: Point; bl: Point } | null;
  cropMode: boolean;
  cropRect: { left: number; top: number; right: number; bottom: number };
  layers: DrawingLayer[];
  activeLayerId: string;
  currentFrame: number;
  totalFrames: number;
  cameraViewMode: boolean;
  isThroughCamera: boolean;
  cameraGuides: boolean;
  showCameraFrame: boolean;
  showSafeArea?: boolean;
  activeCamLayer: DrawingLayer | null;
  activeCamState: { x: number; y: number; zoom: number; rotation: number } | null;
}
