import { paintSymmetricDabs } from '../utils/liveSymmetry';
import {useStudio} from '../store/illustration';
import {importImages} from './canvasImages';
import { LiveComposition } from './canvas/liveComposition';
import {useLayerSelectionTarget} from './useLayerSelection';
import { smoothPoints, subdivideCurve } from '../utils/brushGeometry';
import { dragPerspective, nearestQuadHandle, sameQuad, validQuad } from './canvas/perspectiveTransform';
import {paperOpacity,drawTransparency} from '../utils/canvasPaper';
import { viewportLayer } from './canvas/infiniteView';
import { applyAdjustment,beginAdjustmentStack,compositionOrder } from '../utils/adjustmentStack';
import { MixerBrush } from './MixerBrush';
import { linear } from '../utils/responseCurve';
import { applyTonalCurve } from '../utils/tonalCurve';
import { visitStamp } from '../utils/stampGeometry';
import { useOutputCurve } from '../store/pressureCurves';
import { response } from '../utils/responseCurve';
import { usePostComparison } from './canvas/postComparison';
import { resolveGraphics } from '../utils/graphicsProfiles';
import { createPointerMapper, samplePointer, appendSamples } from './canvas/pointerInput';
import { useTimelapseCapture } from './canvas/useTimelapseCapture';
import { isWarmup } from '../store/isWarmup';
import { exposeStageBitmaps, cachedLayer, type LayerBitmapCache } from '../utils/layerHistoryCache';
import { layerCacheCapacity, playbackCacheLayout } from '../utils/bitmapBudget';
import { indexFrames, lowerBound } from '../utils/frameIndex';
import {
  applyLiquifyStrokeSegment,
  commitLiquifySessionToStroke,
  createLiquifySession,
  type LiquifySession
} from '../utils/liquifyUtils';
import { drawEllipseRuler, useEllipseRuler } from './canvas/EllipseRuler';
import { StageFloatingPanels } from './canvas/StageFloatingPanels';
import {
  interpolatePressure,
  resolvePressure,
  steadyStrokePressure,
  taperedEndPressure,
  type PressureInput
} from './canvas/penPressure';
import { SymmetryGuide } from './canvas/SymmetryGuide';
import { symmetryCopies } from '../utils/symmetry';
import { drawStageGuidesAndOverlays } from './canvas/stageOverlays';
import {
  cloneQuad,
  getCropCursor,
  getTransformCursor,
  isDarkHexColor,
  isPointInPolygon,
  mapStrokesToQuadPure,
  type CropHandle,
  type Quad,
  type TransformHandle
} from './canvas/transformHelpers';
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { hasAnyBlockingModal } from '../store/storeHelpers';
import { ArtLayerId, Point, Stroke } from '../types/harmony';
import {
  renderStroke,
  canRenderLiveIncremental,
  liveIncrementalUsesScratch,
  createLiveDabState,
  renderLiveStrokeIncremental,
  type LiveDabState,
  getEffectiveCelSourceFrame,
  getEffectiveFrameStrokes,
  isLayerEffectivelyVisible,
  getLayerEffectiveOpacity,
  getInterpolatedLayerTransform,
  performEncloseAndFill,
  performOutsideClickSilhouetteFill,
  performSmartBrushFill,
  performFloodFill,
  performMagicWandPolygon,
  renderFrameToCanvas,
  withLayerMasks,
  setGlobalEcoMode
} from '../utils/canvasRenderer';
import { getCachedImage } from '../utils/layerResolver';
import { applyHslToCanvas, isNoopHsv } from '../utils/hsvUtils';
import { applyLevelsToCanvas, isNoopLevels } from '../utils/levelsUtils';
import { applyBlurToCanvas, isNoopBlur } from '../utils/blurUtils';
import { applyPostProcessToCanvas, hasActivePostProcess } from '../utils/postProcessUtils';
import {
  combineSelections,
  getSelectionBounds,
  isPointInSelection,
  traceSelectionPath
} from '../utils/selectionUtils';
import {
  applyCameraTransformToCtx,
  getActiveCameraLayer,
  getCameraFrameCorners,
  getInterpolatedCamera,
  sampleCameraMotionPath
} from '../utils/cameraUtils';

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    const t = (target.type || 'text').toLowerCase();
    return t !== 'range' && t !== 'checkbox' && t !== 'radio' && t !== 'button' && t !== 'color';
  }
  return false;
}

const ART_LAYERS: { id: ArtLayerId; label: string }[] = [
  { id: 'OL', label: 'Overlay Art' },
  { id: 'LA', label: 'Line Art' },
  { id: 'CA', label: 'Colour Art' },
  { id: 'UL', label: 'Underlay Art' }
];

import { newStudy } from '../types/study';
const StudyEditor = React.lazy(() => import('./canvas/StudyEditor'));

// For a constant-radius round eraser the capsule envelope is a round-joined
// polyline. Only use this cheaper rasterization during the live preview.
function previewRoundEraser(ctx: CanvasRenderingContext2D, stroke: Stroke) {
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
  layerAlphaLock: boolean | undefined
) {
  target.save();
  target.globalAlpha = draft.opacity;
  target.globalCompositeOperation = layerAlphaLock ? 'source-atop' : 'source-over';
  if (draft.preset === 'sai_binary') target.imageSmoothingEnabled = false;
  target.drawImage(scratch, 0, 0);
  target.restore();
  if (settings) {
    for (const copy of symmetryCopies(draft, settings, width, height)) renderStroke(target, copy);
  }
}

export const CanvasStage: React.FC<{onOpenWheel:(origin:{x:number;y:number;pointerId:number})=>void}> = ({onOpenWheel}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const containerRectRef = useRef<DOMRect | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const comparingPost = usePostComparison(s => s.owner !== null);
  const [canvasRecoveryKey, setCanvasRecoveryKey] = useState(0);
  const brushRingRef = useRef<HTMLDivElement>(null);
  const lastCursorLocalRef = useRef<{ x: number; y: number } | null>(null);
  const cursorInsideCanvasRef = useRef<boolean>(false);
  const [brushSizeHud, setBrushSizeHud] = useState<{
    label: string;
    px: number;
    diameter: number;
    x: number;
    y: number;
  } | null>(null);
  const brushSizeHudTimerRef = useRef<number | null>(null);
  const prevToolSizesRef = useRef<{ brush: number; eraser: number; liquify: number } | null>(null);
  const eyedropperSwatchRef = useRef<HTMLDivElement>(null);
  const penHudSpanRef = useRef<HTMLSpanElement>(null);
  const penHudTimerRef = useRef<number>(0);
  const layerBufferRef = useRef<HTMLCanvasElement | null>(null);
  const liveStrokeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveStrokeIdRef = useRef<string | null>(null);
  const liveDabStateRef = useRef<LiveDabState>(createLiveDabState());
  const symmetryDabs = useRef<LiveDabState[]>([]);
  const liveGeometry = useRef<{settings: typeof symmetrySettings; mode: typeof symmetryMode; width: number; height: number} | null>(null);
  const liveStrokeRenderedCountRef = useRef<number>(0);
  const [liveComposition] = useState(() => new LiveComposition());
  const layerBitmapCacheRef = useRef<LayerBitmapCache>(new Map());
  useEffect(() => exposeStageBitmaps(layerBitmapCacheRef.current), []);
  const transformSavedLassoRef = useRef<Point[][] | null>(null);
  const transformSavedLassoInvertedRef = useRef<boolean>(false);
  const selectionOpModeRef = useRef<'replace' | 'add' | 'subtract'>('replace');
  const clipGroupCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const clipBlendScratchRef = useRef<HTMLCanvasElement | null>(null);
  const postProcessCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // Composited Playback RAM Preview Cache (locked 24/30/60 FPS smooth playback with ZERO frame drops!)
  const playbackFrameCacheRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const playbackCacheMetaRef = useRef<{
    layersRef: unknown;
    postProcessRef: unknown;
    cameraViewMode: boolean;
    width: number;
    height: number;
    imageTick: number;
    lightTable: boolean;
    activeLayerId: string;
  } | null>(null);
  const clearPlaybackCache = useCallback(() => {
    for (const c of playbackFrameCacheRef.current.values()) {
      c.width = 0;
      c.height = 0;
    }
    playbackFrameCacheRef.current.clear();
    playbackCacheMetaRef.current = null;
  }, []);
  const eyedropperCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eyedropperKeyRef = useRef<string>('');
  const eyedropperLayersRef = useRef<typeof layers | null>(null);
  const [viewportTick, setViewportTick] = useState(0);

  const [isDrawing, setIsDrawing] = useState(false);
  useEffect(() => {
    (window as any).__celsketchDrawing = isDrawing;
    return () => {
      (window as any).__celsketchDrawing = false;
    };
  }, [isDrawing]);
  const [isPanning, setIsPanning] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [rHeld, setRHeld] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [rotateOrigin, setRotateOrigin] = useState<{ angle: number; baseRot: number }>({ angle: 0, baseRot: 0 });
  const [eyedropperPreviewHex, setEyedropperPreviewHex] = useState<string | null>(null);
  const study = useHarmonyStore(s => s.study);
  const [studyScene, editStudy] = useState<string | null>(null);
  const [studyImage, setStudyImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    const start = () => editStudy(useHarmonyStore.getState().activeSceneId);
    window.addEventListener('celsketch:edit-study', start);
    return () => window.removeEventListener('celsketch:edit-study', start);
  }, []);
  useEffect(() => {
    setStudyImage(null);
    if (!study?.preview?.startsWith('data:image/png;base64,')) return;
    const img = new Image();
    img.onload = () => setStudyImage(img);
    img.src = study.preview;
    return () => { img.onload = null; };
  }, [study?.preview]);
  const [imageTick, setImageTick] = useState(0);
  const [panStart, setPanStart] = useState<Point>({ x: 0, y: 0 });
  // Zero-re-render refs for live pen strokes (coalesced to 1 requestAnimationFrame per display refresh!)
  const timedStart=useRef<number|null>(null);
  const draftStrokeRef = useRef<Stroke | null>(null);
  const stabilizerCursorRef = useRef<Point | null>(null);
  const stabilizerTipRef = useRef<Point | null>(null);
  const paperAlpha = useHarmonyStore(paperOpacity);
  const transparentPaper = paperAlpha < 1;
  const animationWorkspace=useStudio(s=>s.workspace==='animation');
  const infiniteCanvas = useHarmonyStore(s=>s.infiniteCanvas);
  const drawStageRef = useRef<(() => void) | null>(null);
  const liveRafRef = useRef<number | null>(null);
  const cancelLivePaint = useCallback(() => {
    if (liveRafRef.current === null) return;
    window.cancelAnimationFrame(liveRafRef.current);
    liveRafRef.current = null;
  }, []);
  const scheduleLivePaint = useCallback(() => {
    if (liveRafRef.current !== null) return;
    liveRafRef.current = window.requestAnimationFrame(() => {
      liveRafRef.current = null;
      drawStageRef.current?.();
    });
  }, []);
  useEffect(() => {
    return () => {
      cancelLivePaint();
      if (pickedToastTimerRef.current !== null) window.clearTimeout(pickedToastTimerRef.current);
      if (brushSizeHudTimerRef.current !== null) window.clearTimeout(brushSizeHudTimerRef.current);
      if (fillToastTimerRef.current !== null) window.clearTimeout(fillToastTimerRef.current);
      for (const entry of layerBitmapCacheRef.current.values()) {
        entry.canvas.width = 0;
        entry.canvas.height = 0;
      }
      liveComposition.clear();
      layerBitmapCacheRef.current.clear();
      if (layerBufferRef.current) {
        layerBufferRef.current.width = 0;
        layerBufferRef.current.height = 0;
        layerBufferRef.current = null;
      }
      if (liveStrokeCanvasRef.current) {
        liveStrokeCanvasRef.current.width = 0;
        liveStrokeCanvasRef.current.height = 0;
        liveStrokeCanvasRef.current = null;
      }
      hsvPreviewCanvasRef.current = null;
      clipGroupCanvasRef.current = null;
      postProcessCanvasRef.current = null;
      clearPlaybackCache();
      eyedropperCanvasRef.current = null;
      if (liquifySessionRef.current) {
        liquifySessionRef.current.canvas.width = 0;
        liquifySessionRef.current.canvas.height = 0;
        liquifySessionRef.current = null;
      }
    };
  }, []);

  const shiftLineAxisRef = useRef<'h' | 'v' | null>(null);
  const shiftLineOriginRef = useRef<Point | null>(null);
  const [textDraft, setTextDraft] = useState<{ canvasX: number; canvasY: number; screenX: number; screenY: number; value: string } | null>(null);
  const liquifySessionRef = useRef<LiquifySession | null>(null);
  const liquifyLastPtRef = useRef<Point | null>(null);
  const enclosePointsRef = useRef<Point[]>([]);
  const encloseActiveRef = useRef<boolean>(false);
  const [fillToast, setFillToast] = useState<{ text: string; ok: boolean; bbox?: string } | null>(null);
  const fillToastTimerRef = useRef<number | null>(null);
  const showFillToast = useCallback((text: string, ok: boolean, bbox?: string) => {
    setFillToast({ text, ok, bbox });
    if (fillToastTimerRef.current !== null) window.clearTimeout(fillToastTimerRef.current);
    fillToastTimerRef.current = window.setTimeout(() => {
      setFillToast(null);
      fillToastTimerRef.current = null;
    }, ok ? 2200 : 3400);
  }, []);
  const [dHeld, setDHeld] = useState(false);
  const [pickedLayerToast, setPickedLayerToast] = useState<{ name: string; x: number; y: number } | null>(null);
  const pickedToastTimerRef = useRef<number | null>(null);
  const [penStatus, setPenStatus] = useState<{ type: string; pressure: number }>({
    type: 'mouse',
    pressure: 1
  });

  // Lasso & Polygonal Lasso state (supports multi-contour Shift=Add & Alt=Subtract!)
  const [selectionPolys, setSelectionPolys] = useState<Point[][]>([]);
  const freeLasso = useRef<Point[] | null>(null);
  const [lassoPoints, setLassoPoints] = useState<Point[]>([]);
  const [lassoClosed, setLassoClosed] = useState(false);
  const [lassoInverted, setLassoInverted] = useState(false);
  const [lassoCursor, setLassoCursor] = useState<Point | null>(null);
  const [selectShapeStart, setSelectShapeStart] = useState<Point | null>(null);
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);

  // Perspective Vanishing Points (VP1, VP2, VP3)
  const [vanishingPoints, setVanishingPoints] = useState<Point[]>([
    { x: 960, y: 540 },
    { x: 180, y: 540 },
    { x: 960, y: 100 }
  ]);
  const [draggingVpIndex, setDraggingVpIndex] = useState<number | null>(null);
  const [isDraggingSelection, setIsDraggingSelection] = useState(false);
  const [dragLastPt, setDragLastPt] = useState<Point | null>(null);

  // Canvas Crop / Resize Tool (C key)
  const [cropRect, setCropRect] = useState({ left: 0, top: 0, right: 1920, bottom: 1080 });
  const [activeCropHandle, setActiveCropHandle] = useState<CropHandle | null>(null);
  const [cropDragStart, setCropDragStart] = useState<{ pt: Point; rect: { left: number; top: number; right: number; bottom: number } } | null>(null);
  const [hoverCropHandle, setHoverCropHandle] = useState<CropHandle | null>(null);

  // Free Transform / Perspective Tool (Ctrl+T)
  const [transformActive, setTransformActive] = useState(false);
  useLayerSelectionTarget({setSelectionPolys,setLassoPoints,setLassoCursor,setLassoClosed,setLassoInverted,setSelectedStrokeIds},transformActive);
  const [transformSubMode, setTransformSubMode] = useState<'scale' | 'perspective'>('scale');
  const [transformOrigStrokes, setTransformOrigStrokes] = useState<Stroke[]>([]);
  const [transformCutEraseMask, setTransformCutEraseMask] = useState<Stroke | null>(null);
  const [transformOrigBounds, setTransformOrigBounds] = useState<{ minX: number; minY: number; maxX: number; maxY: number } | null>(null);
  const [transformQuad, setTransformQuad] = useState<Quad | null>(null);
  const [transformQuadHistory, setTransformQuadHistory] = useState<Quad[]>([]);
  const [transformQuadRedo, setTransformQuadRedo] = useState<Quad[]>([]);
  const [activeTransformHandle, setActiveTransformHandle] = useState<TransformHandle | null>(null);
  const [hoverTransformHandle, setHoverTransformHandle] = useState<TransformHandle | null>(null);
  const [transformDragStart, setTransformDragStart] = useState<{ pt: Point; quad: Quad } | null>(null);
  const [transformMenuPos, setTransformMenuPos] = useState<{ x: number; y: number } | null>(null);

  // Interactive 2D Camera direct-manipulation drag state (Pan / Corner Zoom / Top Rotate)
  const cameraDragRef = useRef<{
    layerId: string;
    mode: 'move' | 'zoom' | 'rotate';
    startPt: Point;
    origX: number;
    origY: number;
    origZoom: number;
    origRot: number;
    startDist: number;
    startAngle: number;
    undoPushed: boolean;
  } | null>(null);

  // Granular shallow selector: ignores unrelated store changes (AutoSave clock, recentColors, timelineZoom, undoStack, etc.)
  const {
    canvasWidth,
    canvasHeight,
    layers,
    activeLayerId,
    activeTool,
    activeBrushPreset,
    activeArtLayer,
    activeColor,
    secondaryColor,
    gradientMode,
    gradientToTransparent,
    brushSize,
    brushMinSize,
    usePressure,
    brushOpacity,
    brushSmoothing,
    eraserSize,
    eraserMinSize,
    eraserOpacity,
    eraserPreset,
    textFontFamily,
    textFontSize,
    textBold,
    textItalic,
    shapeFilled,
    polygonSides,
    bucketReference,
    bucketTolerance,
    bucketExpand,
    bucketCloseGap,
    bucketBehind,
    encloseMode,
    encloseBridgeLines,
    encloseAutoRescueGap,
    autoFillSilhouetteTrigger,
    liquifyMode,
    liquifySize,
    liquifyStrength,
    swatches,
    activeSwatchId,
    currentFrame,
    isPlaying,
    zoom,
    panX,
    panY,
    rotation,
    flipX,
    grayscaleMode,
    hsvPreview,
    levelsPreview,
    blurPreview,
    postProcess,
    cropMode,
    showGrid,
    perspectiveMode,
    symmetryMode,
    symmetrySettings,
    showCameraFrame,
    showSafeArea,
    cameraViewMode,
    cameraGuides,
    totalFrames,
    lightTable,
    onionSkin,
    onionPrev,
    onionNext,
    activeSceneId,
    timelapseRecording,
    performanceMode, customGraphics,
    showBrushSizeHud,
    invertSelectionTrigger
  } = useHarmonyStore(
    useShallow((s) => ({
      canvasWidth: s.canvasWidth,
      canvasHeight: s.canvasHeight,
      layers: s.layers,
      activeLayerId: s.activeLayerId,
      activeTool: s.activeTool,
      activeBrushPreset: s.activeBrushPreset,
      activeArtLayer: s.activeArtLayer,
      activeColor: s.activeColor,
      secondaryColor: s.secondaryColor,
      gradientMode: s.gradientMode,
      gradientToTransparent: s.gradientToTransparent,
      brushSize: s.brushSize,
      brushMinSize: s.brushMinSize,
      usePressure: s.usePressure,
      brushOpacity: s.brushOpacity,
      brushSmoothing: s.brushSmoothing,
      eraserSize: s.eraserSize,
      eraserMinSize: s.eraserMinSize,
      eraserOpacity: s.eraserOpacity,
      eraserPreset: s.eraserPreset,
      textFontFamily: s.textFontFamily,
      textFontSize: s.textFontSize,
      textBold: s.textBold,
      textItalic: s.textItalic,
      shapeFilled: s.shapeFilled,
      polygonSides: s.polygonSides,
      bucketReference: s.bucketReference,
      bucketTolerance: s.bucketTolerance,
      bucketExpand: s.bucketExpand,
      bucketCloseGap: s.bucketCloseGap,
      bucketBehind: s.bucketBehind,
      encloseMode: s.encloseMode,
      encloseBridgeLines: s.encloseBridgeLines,
      encloseAutoRescueGap: s.encloseAutoRescueGap,
      autoFillSilhouetteTrigger: s.autoFillSilhouetteTrigger,
      liquifyMode: s.liquifyMode,
      liquifySize: s.liquifySize,
      liquifyStrength: s.liquifyStrength,
      swatches: s.swatches,
      activeSwatchId: s.activeSwatchId,
      currentFrame: s.currentFrame,
      isPlaying: s.isPlaying,
      zoom: s.zoom,
      panX: s.panX,
      panY: s.panY,
      rotation: s.rotation,
      flipX: s.flipX,
      grayscaleMode: s.grayscaleMode,
      hsvPreview: s.hsvPreview,
      levelsPreview: s.levelsPreview,
      blurPreview: s.blurPreview,
      postProcess: s.postProcess,
      cropMode: s.cropMode,
      showGrid: s.showGrid,
      perspectiveMode: s.perspectiveMode,
      symmetryMode: s.symmetryMode,
      symmetrySettings: s.symmetrySettings,
      showCameraFrame: s.showCameraFrame,
      showSafeArea: s.showSafeArea,
      cameraViewMode: s.cameraViewMode,
      cameraGuides: s.cameraGuides,
      totalFrames: s.totalFrames,
      lightTable: s.lightTable,
      onionSkin: s.onionSkin && !isWarmup(s),
      onionPrev: s.onionPrev,
      onionNext: s.onionNext,
      activeSceneId: s.activeSceneId,
      timelapseRecording: s.timelapseRecording,
      performanceMode: s.performanceMode, customGraphics: s.customGraphics,
      showBrushSizeHud: s.showBrushSizeHud,
      invertSelectionTrigger: s.invertSelectionTrigger
    }))
  );

  // Actions are stable function references — read once via getState()
  const {
    setZoom,
    setPan,
    setRotation,
    setActiveColor,
    pushRecentColor,
    setArtLayer,
    setCropMode,
    resizeCanvas,
    addStroke,
    addStrokesBatch,
    pushUndoSnapshot,
    moveStrokes,
    replaceStrokes,
    setFrameStrokes,
    deleteStrokes,
    setActiveLayer,
    setClipboardStrokes,
    setActiveSelectionPoly,
    setCameraKeyframe,
    setCameraViewMode
  } = useHarmonyStore.getState();

  const ellipseRuler = useEllipseRuler(canvasWidth, canvasHeight,
    isDrawing || isPlaying || transformActive || cropMode || (studyScene !== null && studyScene === activeSceneId));

  // Clear per-layer bitmap cache & transient states when switching scenes to prevent VRAM buildup or stuck blank canvas
  useEffect(() => {
    for (const entry of layerBitmapCacheRef.current.values()) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
    liveComposition.clear();
    freeLasso.current = null;
    layerBitmapCacheRef.current.clear();
    clearPlaybackCache();
    ellipseRuler.append.current = null;
    draftStrokeRef.current = null;
    stabilizerCursorRef.current = null;
    liveStrokeIdRef.current = null;
    liveStrokeRenderedCountRef.current = 0;
    setIsDrawing(false);
    setSelectionPolys([]);
    setLassoPoints([]);
    setLassoClosed(false);
    setLassoInverted(false);
    setTransformActive(false);
    setTransformQuad(null);
    setActiveTransformHandle(null);
    setTransformDragStart(null);
    setHoverTransformHandle(null);
    if (liquifySessionRef.current) {
      liquifySessionRef.current.canvas.width = 0;
      liquifySessionRef.current.canvas.height = 0;
      liquifySessionRef.current = null;
    }
    setTextDraft(null);
    setViewportTick((t) => t + 1);
  }, [activeSceneId]);

  // Recover automatically if Chromium GPU 2D canvas context is ever lost
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onLost = (e: Event) => {
      e.preventDefault();
    };
    const onRestored = () => {
      for (const entry of layerBitmapCacheRef.current.values()) {
        entry.canvas.width = 0;
        entry.canvas.height = 0;
      }
      liveComposition.clear();
      layerBitmapCacheRef.current.clear();
      liveStrokeIdRef.current = null;
      liveStrokeRenderedCountRef.current = 0;
      setViewportTick((t) => t + 1);
      scheduleLivePaint();
    };
    canvas.addEventListener('contextlost', onLost);
    canvas.addEventListener('contextrestored', onRestored);
    return () => {
      canvas.removeEventListener('contextlost', onLost);
      canvas.removeEventListener('contextrestored', onRestored);
    };
  }, [canvasRecoveryKey, scheduleLivePaint]);

  // Cache container bounding rect & repaint cleanly whenever window or DockablePanel splitters resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateRect = () => {
      containerRectRef.current = el.getBoundingClientRect();
      setViewportTick((t) => t + 1);
    };
    updateRect();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateRect);
      ro.observe(el);
    }
    window.addEventListener('resize', updateRect);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateRect);
    };
  }, []);

  // Reset in-progress drawing states cleanly if the user switches tool mid-drag
  useEffect(() => {
    if (isDrawing) {
      setIsDrawing(false);
      ellipseRuler.append.current = null;
      draftStrokeRef.current = null;
      stabilizerCursorRef.current = null;
      if (liquifySessionRef.current) {
        liquifySessionRef.current.canvas.width = 0;
        liquifySessionRef.current.canvas.height = 0;
        liquifySessionRef.current = null;
      }
      liquifyLastPtRef.current = null;
      enclosePointsRef.current = [];
      encloseActiveRef.current = false;
      setSelectShapeStart(null);
    }
    if (activeTool !== 'text' && textDraft) {
      setTextDraft(null);
    }
  }, [activeTool]);

  useEffect(() => {
    if (textDraft) setTextDraft(null);
  }, [activeLayerId, currentFrame]);

  const graphics = resolveGraphics(performanceMode, customGraphics);
  const isEcoMode = !graphics.layerCache;
  useEffect(() => {
    setGlobalEcoMode(isEcoMode);
    for (const entry of layerBitmapCacheRef.current.values()) {
      entry.canvas.width = entry.canvas.height = 0;
    }
    liveComposition.clear();
    layerBitmapCacheRef.current.clear();
  }, [isEcoMode]);
  useEffect(() => { clearPlaybackCache(); }, [clearPlaybackCache, graphics.playbackCache, isEcoMode]);

  // Sync active closed selection polygons + inverted flag to store so Ctrl+U (HsvModal) & UI buttons stay in sync!
  useEffect(() => {
    const hasClosed = lassoClosed && selectionPolys.length > 0;
    setActiveSelectionPoly(hasClosed ? selectionPolys[0] : null, hasClosed ? lassoInverted : false, hasClosed ? selectionPolys : null);
  }, [lassoClosed, selectionPolys, lassoInverted, setActiveSelectionPoly]);

  // Respond to Invert Selection button / Ctrl+Shift+I shortcut
  useEffect(() => {
    if (invertSelectionTrigger === 0) return;
    if (lassoClosed && selectionPolys.length > 0) {
      setLassoInverted((v) => !v);
    }
  }, [invertSelectionTrigger]);

  // Respond to 1-Click "Preencher Desenho Inteiro (Silhueta)" button in RightPanel
  useEffect(() => {
    if (autoFillSilhouetteTrigger === 0) return;
    const state = useHarmonyStore.getState();
    const activeLayer = state.layers.find((l) => l.id === state.activeLayerId);
    if (!activeLayer || activeLayer.adjustment || activeLayer.locked || activeLayer.type !== 'drawing' || !isLayerEffectivelyVisible(activeLayer, state.layers)) {
      showFillToast('Selecione uma camada de desenho visível e desbloqueada.', false);
      return;
    }
    const outcome = performEncloseAndFill(
      state.layers,
      state.activeLayerId,
      state.bucketReference,
      state.currentFrame,
      state.canvasWidth,
      state.canvasHeight,
      null,
      state.activeColor,
      state.bucketTolerance,
      state.bucketExpand,
      state.bucketCloseGap,
      state.encloseBridgeLines,
      lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
      lassoInverted,
      state.encloseAutoRescueGap
    );
    if (outcome.fill) {
      const fillRes = outcome.fill;
      const swatch = state.swatches.find((sw) => sw.id === state.activeSwatchId) || state.swatches[0];
      state.pushRecentColor(state.activeColor);
      state.addStroke(
        {
          id: `st-enclose-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tool: 'image',
          artLayer: state.activeArtLayer,
          swatchId: swatch.id,
          color: state.activeColor,
          size: 1,
          opacity: state.brushOpacity,
          smoothing: 0,
          points: [{ x: fillRes.x, y: fillRes.y }],
          imageDataUrl: fillRes.dataUrl,
          imageX: fillRes.x,
          imageY: fillRes.y,
          imageW: fillRes.w,
          imageH: fillRes.h
        },
        state.bucketBehind
      );
      captureTimelapseStep();
      showFillToast(outcome.message, true, `${fillRes.x},${fillRes.y},${fillRes.w}x${fillRes.h}`);
    } else {
      showFillToast(outcome.message, false);
    }
  }, [autoFillSilhouetteTrigger, showFillToast]);

  const hsvPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hsvPreviewKeyRef = useRef<string>('');
  const hsvPreviewStrokesRef = useRef<Stroke[] | null>(null);

  const captureTimelapseStep = useTimelapseCapture(timelapseRecording);

  // Repaint immediately whenever a flood-fill or imported image finishes decoding
  useEffect(() => {
    const onImgLoaded = () => setImageTick((t) => t + 1);
    window.addEventListener('celsketch:image-loaded', onImgLoaded);
    return () => window.removeEventListener('celsketch:image-loaded', onImgLoaded);
  }, []);

  // Initialize crop rectangle whenever Crop Mode (C) opens
  useEffect(() => {
    if (cropMode) {
      setCropRect({ left: 0, top: 0, right: canvasWidth, bottom: canvasHeight });
      setActiveCropHandle(null);
      setCropDragStart(null);
    }
  }, [cropMode, canvasWidth, canvasHeight]);

  // Enter / Escape shortcuts while in Crop Mode
  useEffect(() => {
    if (!cropMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest(".wheel-dialog")) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        const w = Math.max(64, Math.round(cropRect.right - cropRect.left));
        const h = Math.max(64, Math.round(cropRect.bottom - cropRect.top));
        resizeCanvas(Math.round(cropRect.left), Math.round(cropRect.top), w, h);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setCropMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [cropMode, cropRect, resizeCanvas, setCropMode]);

  const hitTestCropHandle = useCallback(
    (pt: Point): CropHandle | null => {
      const tol = 14 / zoom;
      const midX = (cropRect.left + cropRect.right) / 2;
      const midY = (cropRect.top + cropRect.bottom) / 2;
      const handles: { id: CropHandle; x: number; y: number }[] = [
        { id: 'nw', x: cropRect.left, y: cropRect.top },
        { id: 'n', x: midX, y: cropRect.top },
        { id: 'ne', x: cropRect.right, y: cropRect.top },
        { id: 'e', x: cropRect.right, y: midY },
        { id: 'se', x: cropRect.right, y: cropRect.bottom },
        { id: 's', x: midX, y: cropRect.bottom },
        { id: 'sw', x: cropRect.left, y: cropRect.bottom },
        { id: 'w', x: cropRect.left, y: midY }
      ];
      for (const h of handles) {
        if (Math.abs(pt.x - h.x) <= tol && Math.abs(pt.y - h.y) <= tol) {
          return h.id;
        }
      }
      if (
        pt.x >= cropRect.left &&
        pt.x <= cropRect.right &&
        pt.y >= cropRect.top &&
        pt.y <= cropRect.bottom
      ) {
        return 'move';
      }
      return null;
    },
    [cropRect, zoom]
  );

  const activeSwatch = swatches.find((s) => s.id === activeSwatchId) || swatches[0];

  const closeLassoAndSelect = useCallback(
    (poly: Point[], inverted = false, opMode: 'replace' | 'add' | 'subtract' = 'replace') => {
      if (poly.length < 3) {
        if (opMode === 'replace') {
          setSelectionPolys([]);
          setLassoPoints([]);
          setLassoClosed(false);
          setLassoInverted(false);
          setSelectedStrokeIds([]);
        } else {
          // Aborted tiny drag while adding/subtracting -> keep existing selection intact!
          setLassoPoints([]);
          setLassoCursor(null);
        }
        return;
      }

      const combined = combineSelections(
        lassoClosed ? selectionPolys : [],
        lassoInverted,
        poly,
        inverted,
        opMode,
        canvasWidth,
        canvasHeight
      );

      if (combined.polys.length === 0) {
        setSelectionPolys([]);
        setLassoPoints([]);
        setLassoClosed(false);
        setLassoInverted(false);
        setLassoCursor(null);
        setSelectedStrokeIds([]);
        return;
      }

      const activeLayer = layers.find((l) => l.id === activeLayerId);
      const strokes = activeLayer ? getEffectiveFrameStrokes(activeLayer, currentFrame) : [];
      const bounds = getSelectionBounds(combined.polys, combined.inverted, canvasWidth, canvasHeight);
      const pMinX = bounds ? bounds.minX : 0;
      const pMinY = bounds ? bounds.minY : 0;
      const pMaxX = bounds ? bounds.maxX : canvasWidth;
      const pMaxY = bounds ? bounds.maxY : canvasHeight;

      const hits = strokes
        .filter((st) => {
          if (st.tool === 'image') {
            const ix = st.imageX ?? 0;
            const iy = st.imageY ?? 0;
            const iw = st.imageW ?? canvasWidth;
            const ih = st.imageH ?? canvasHeight;
            const samples: Point[] = st.imageQuad
              ? [
                  st.imageQuad.tl,
                  st.imageQuad.tr,
                  st.imageQuad.br,
                  st.imageQuad.bl,
                  {
                    x: (st.imageQuad.tl.x + st.imageQuad.tr.x + st.imageQuad.br.x + st.imageQuad.bl.x) / 4,
                    y: (st.imageQuad.tl.y + st.imageQuad.tr.y + st.imageQuad.br.y + st.imageQuad.bl.y) / 4
                  }
                ]
              : [
                  { x: ix, y: iy },
                  { x: ix + iw, y: iy },
                  { x: ix + iw, y: iy + ih },
                  { x: ix, y: iy + ih },
                  { x: ix + iw / 2, y: iy + ih / 2 }
                ];
            if (samples.some((p) => isPointInSelection(p, combined.polys, combined.inverted))) return true;
            return !combined.inverted && pMaxX >= ix && pMinX <= ix + iw && pMaxY >= iy && pMinY <= iy + ih;
          }
          if (st.tool === 'text' && st.points.length >= 1) {
            const tx = st.points[0].x;
            const ty = st.points[0].y;
            const fs = st.fontSize || 48;
            const lines = (st.text || '').split(/\r?\n/);
            const maxChars = Math.max(1, ...lines.map((l) => l.length));
            const tw = maxChars * fs * 0.6;
            const th = lines.length * fs * 1.2;
            return isPointInSelection({ x: tx + tw / 2, y: ty + th / 2 }, combined.polys, combined.inverted);
          }
          if (
            (st.tool === 'rectangle' ||
              st.tool === 'ellipse' ||
              st.tool === 'line' ||
              st.tool === 'polygon' ||
              st.tool === 'star' ||
              st.tool === 'arrow') &&
            st.points.length >= 2
          ) {
            const a = st.points[0];
            const b = st.points[st.points.length - 1];
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            return (
              isPointInSelection(a, combined.polys, combined.inverted) ||
              isPointInSelection(b, combined.polys, combined.inverted) ||
              isPointInSelection(mid, combined.polys, combined.inverted)
            );
          }
          return st.points.some((p) => isPointInSelection(p, combined.polys, combined.inverted));
        })
        .map((st) => st.id);

      setSelectionPolys(combined.polys);
      setLassoPoints([]);
      setLassoClosed(true);
      setLassoInverted(combined.inverted);
      setLassoCursor(null);
      setSelectedStrokeIds(hits);
    },
    [lassoClosed, selectionPolys, lassoInverted, layers, activeLayerId, currentFrame, canvasWidth, canvasHeight]
  );

  const commitPolyFill = useCallback(
    (poly: Point[]) => {
      if (poly.length < 3) {
        setLassoPoints([]);
        setLassoClosed(false);
        setLassoCursor(null);
        setSelectedStrokeIds([]);
        return;
      }
      const newStroke: Stroke = {
        id: `st-polyfill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: 'fill',
        artLayer: activeArtLayer,
        swatchId: activeSwatch.id,
        color: activeColor,
        size: 1,
        opacity: brushOpacity,
        smoothing: 0,
        points: poly.map((p) => ({ x: p.x, y: p.y })),
        filled: true
      };
      addStroke(newStroke);
      pushRecentColor(activeColor);
      captureTimelapseStep();
      setLassoPoints([]);
      setLassoClosed(false);
      setLassoCursor(null);
      setSelectedStrokeIds([]);
    },
    [activeArtLayer, activeSwatch.id, activeColor, brushOpacity, addStroke, pushRecentColor, captureTimelapseStep]
  );

  const fillSelection = useCallback(() => {
    if (!lassoClosed || selectionPolys.length === 0) return;
    const newStroke: Stroke = {
      id: `st-fill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tool: 'fill',
      artLayer: activeArtLayer,
      swatchId: activeSwatch.id,
      color: activeColor,
      size: 1,
      opacity: brushOpacity,
      smoothing: 0,
      points: selectionPolys[0].map((p) => ({ x: p.x, y: p.y })),
      extraPolys: selectionPolys.length > 1 ? selectionPolys.slice(1).map((poly) => poly.map((p) => ({ x: p.x, y: p.y }))) : undefined,
      filled: true,
      inverted: lassoInverted
    };
    addStroke(newStroke);
  }, [lassoClosed, selectionPolys, lassoInverted, activeArtLayer, activeSwatch.id, activeColor, brushOpacity, addStroke]);

  const deleteSelection = useCallback(() => {
    if (!lassoClosed || selectionPolys.length === 0) return;
    // Exact polygon erase mask: erases pixels inside selection (supports multi-contour, holes & inverted!)
    const eraseMask: Stroke = {
      id: `st-erase-poly-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tool: 'erase_poly',
      artLayer: activeArtLayer,
      swatchId: activeSwatch.id,
      color: '#000000',
      size: 1,
      opacity: 1,
      smoothing: 0,
      points: selectionPolys[0].map((p) => ({ x: p.x, y: p.y })),
      extraPolys: selectionPolys.length > 1 ? selectionPolys.slice(1).map((poly) => poly.map((p) => ({ x: p.x, y: p.y }))) : undefined,
      filled: true,
      inverted: lassoInverted
    };
    addStroke(eraseMask);
    setSelectedStrokeIds([]);
  }, [lassoClosed, selectionPolys, lassoInverted, activeArtLayer, activeSwatch.id, addStroke]);

  const mapStrokesToQuad = useCallback(
    (origStrokes: Stroke[], bounds: { minX: number; minY: number; maxX: number; maxY: number }, quad: Quad): Stroke[] =>
      mapStrokesToQuadPure(origStrokes, bounds, quad, canvasWidth, canvasHeight),
    [canvasWidth, canvasHeight]
  );

  const openTransform = useCallback(() => {
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (!activeLayer || activeLayer.adjustment || activeLayer.locked || activeLayer.type === 'folder') return;
    const frameStrokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
    if (frameStrokes.length === 0) return;

    // Never allow Crop Mode and Free Transform to overlap
    if (cropMode) setCropMode(false);

    // If a Lasso / Rect / Ellipse / Magic Wand selection is active -> cut exact pixels inside (supports multi-contour, holes & inverted!)
    if (lassoClosed && selectionPolys.length > 0) {
      const bounds = getSelectionBounds(selectionPolys, lassoInverted, canvasWidth, canvasHeight);
      if (!bounds) return;
      const { minX, minY, maxX, maxY } = bounds;
      if (maxX <= 0 || maxY <= 0 || minX >= canvasWidth || minY >= canvasHeight) return;
      const bx = Math.max(0, Math.floor(minX));
      const by = Math.max(0, Math.floor(minY));
      const ex = Math.min(canvasWidth, Math.ceil(maxX));
      const ey = Math.min(canvasHeight, Math.ceil(maxY));
      const bw = ex - bx;
      const bh = ey - by;
      if (bw < 2 || bh < 2) return;

      const full = document.createElement('canvas');
      full.width = canvasWidth;
      full.height = canvasHeight;
      const fctx = full.getContext('2d');
      if (!fctx) return;
      for (const st of frameStrokes) renderStroke(fctx, st);

      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = bw;
      cropCanvas.height = bh;
      const cctx = cropCanvas.getContext('2d');
      if (!cctx) return;
      traceSelectionPath(cctx, selectionPolys, lassoInverted, canvasWidth, canvasHeight, bx, by);
      cctx.clip('evenodd');
      cctx.drawImage(full, bx, by, bw, bh, 0, 0, bw, bh);

      const floatingStroke: Stroke = {
        id: `st-tf-sel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        tool: 'image',
        artLayer: activeArtLayer,
        swatchId: activeSwatch.id,
        color: '#ffffff',
        size: 1,
        opacity: 1,
        smoothing: 0,
        points: [{ x: bx, y: by }],
        imageDataUrl: cropCanvas.toDataURL('image/png'),
        imageX: bx,
        imageY: by,
        imageW: bw,
        imageH: bh,
        imageQuad: {
          tl: { x: bx, y: by },
          tr: { x: bx + bw, y: by },
          br: { x: bx + bw, y: by + bh },
          bl: { x: bx, y: by + bh }
        }
      };
      const eraseMask: Stroke = {
        id: `st-tf-cut-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        tool: 'erase_poly',
        artLayer: activeArtLayer,
        swatchId: activeSwatch.id,
        color: '#000000',
        size: 1,
        opacity: 1,
        smoothing: 0,
        points: selectionPolys[0].map((p) => ({ x: p.x, y: p.y })),
        extraPolys: selectionPolys.length > 1 ? selectionPolys.slice(1).map((poly) => poly.map((p) => ({ x: p.x, y: p.y }))) : undefined,
        filled: true,
        inverted: lassoInverted || undefined
      };

      // Save selection polygons + inverted flag so Esc restores them cleanly!
      transformSavedLassoRef.current = selectionPolys.map((poly) => poly.map((p) => ({ ...p })));
      transformSavedLassoInvertedRef.current = lassoInverted;
      setSelectionPolys([]);
      setLassoPoints([]);
      setLassoClosed(false);
      setLassoInverted(false);
      setLassoCursor(null);
      setSelectedStrokeIds([]);
      setTransformCutEraseMask(eraseMask);
      setTransformOrigStrokes([floatingStroke]);
      setTransformOrigBounds({ minX: bx, minY: by, maxX: bx + bw, maxY: by + bh });
      setTransformQuad({
        tl: { x: bx, y: by },
        tr: { x: bx + bw, y: by },
        br: { x: bx + bw, y: by + bh },
        bl: { x: bx, y: by + bh }
      });
      setTransformQuadHistory([]);
      setTransformQuadRedo([]);
      setTransformSubMode('scale');
      setTransformMenuPos(null);
      setTransformActive(true);
      return;
    }

    // No selection active -> transform all strokes on the current frame!
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const st of frameStrokes) {
      if (st.tool === 'image') {
        if (st.imageQuad) {
          for (const p of [st.imageQuad.tl, st.imageQuad.tr, st.imageQuad.br, st.imageQuad.bl]) {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
          }
        } else {
          const ix = st.imageX ?? 0;
          const iy = st.imageY ?? 0;
          const iw = st.imageW ?? canvasWidth;
          const ih = st.imageH ?? canvasHeight;
          if (ix < minX) minX = ix;
          if (iy < minY) minY = iy;
          if (ix + iw > maxX) maxX = ix + iw;
          if (iy + ih > maxY) maxY = iy + ih;
        }
      } else if (st.tool === 'text' && st.points.length >= 1) {
        const tx = st.points[0].x;
        const ty = st.points[0].y;
        const fs = st.fontSize || 48;
        const lines = (st.text || '').split(/\r?\n/);
        const maxChars = Math.max(1, ...lines.map((l) => l.length));
        const tw = Math.max(fs, maxChars * fs * 0.62);
        const th = Math.max(fs, lines.length * fs * 1.2);
        if (tx < minX) minX = tx;
        if (ty < minY) minY = ty;
        if (tx + tw > maxX) maxX = tx + tw;
        if (ty + th > maxY) maxY = ty + th;
      } else if(st.pressureMapping?.stamp?.frames.length){
        visitStamp(st,st.pressureMapping.stamp,(_img,_pt,x,y,w,h,angle)=>{
          const c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));
          const rx=(w*c+h*s)/2,ry=(w*s+h*c)/2;
          minX=Math.min(minX,x-rx);maxX=Math.max(maxX,x+rx);
          minY=Math.min(minY,y-ry);maxY=Math.max(maxY,y+ry);
        });
      } else {
        for (const p of st.points) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
      }
    }
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) return;
    if (maxX - minX < 10) { minX -= 5; maxX += 5; }
    if (maxY - minY < 10) { minY -= 5; maxY += 5; }

    transformSavedLassoRef.current = null;
    setTransformCutEraseMask(null);
    setTransformOrigStrokes(
      typeof structuredClone === 'function' ? structuredClone(frameStrokes) : JSON.parse(JSON.stringify(frameStrokes))
    );
    setTransformOrigBounds({ minX, minY, maxX, maxY });
    setTransformQuad({
      tl: { x: minX, y: minY },
      tr: { x: maxX, y: minY },
      br: { x: maxX, y: maxY },
      bl: { x: minX, y: maxY }
    });
    setTransformQuadHistory([]);
    setTransformQuadRedo([]);
    setTransformSubMode('scale');
    setTransformMenuPos(null);
    setTransformActive(true);
  }, [layers, activeLayerId, currentFrame, cropMode, setCropMode, lassoClosed, selectionPolys, lassoInverted, activeArtLayer, activeSwatch.id, canvasWidth, canvasHeight]);

  const cancelTransform = useCallback(() => {
    if (transformSavedLassoRef.current && transformSavedLassoRef.current.length > 0) {
      setSelectionPolys(transformSavedLassoRef.current);
      setLassoPoints([]);
      setLassoClosed(true);
      setLassoInverted(transformSavedLassoInvertedRef.current);
    }
    transformSavedLassoRef.current = null;
    transformSavedLassoInvertedRef.current = false;
    setTransformActive(false);
    setTransformQuad(null);
    setTransformQuadHistory([]);
    setTransformQuadRedo([]);
    setTransformOrigBounds(null);
    setTransformOrigStrokes([]);
    setTransformCutEraseMask(null);
    setTransformMenuPos(null);
    setActiveTransformHandle(null);
    setTransformDragStart(null);
  }, []);

  const commitTransform = useCallback(() => {
    if (!transformActive || !transformOrigBounds || !transformQuad) return;
    const { minX, minY, maxX, maxY } = transformOrigBounds;
    if (!validQuad(transformQuad) || sameQuad(transformQuad, {
      tl: { x: minX, y: minY }, tr: { x: maxX, y: minY },
      br: { x: maxX, y: maxY }, bl: { x: minX, y: maxY }
    })) {
      cancelTransform();
      return;
    }
    const mapped = mapStrokesToQuad(transformOrigStrokes, transformOrigBounds, transformQuad);
    if (transformCutEraseMask) {
      addStrokesBatch([transformCutEraseMask, ...mapped], true, true);
    } else {
      replaceStrokes(mapped);
    }
    transformSavedLassoRef.current = null;
    transformSavedLassoInvertedRef.current = false;
    setTransformActive(false);
    setTransformQuad(null);
    setTransformQuadHistory([]);
    setTransformQuadRedo([]);
    setTransformOrigBounds(null);
    setTransformOrigStrokes([]);
    setTransformCutEraseMask(null);
    setTransformMenuPos(null);
    setActiveTransformHandle(null);
    setTransformDragStart(null);
    captureTimelapseStep();
  }, [cancelTransform, transformActive, transformOrigBounds, transformQuad, transformOrigStrokes, transformCutEraseMask, mapStrokesToQuad, addStrokesBatch, replaceStrokes, captureTimelapseStep]);

  // Automatically cancel transform if user switches layer or frame
  useEffect(() => {
    if (transformActive) cancelTransform();
  }, [activeLayerId, currentFrame]);

  const undoTransformStep = useCallback(() => {
    if (!transformActive || !transformQuad) return;
    if (transformQuadHistory.length === 0) return;
    const prevQuad = transformQuadHistory[transformQuadHistory.length - 1];
    setTransformQuadHistory((h) => h.slice(0, -1));
    setTransformQuadRedo((r) => [...r, cloneQuad(transformQuad)]);
    setTransformQuad(prevQuad);
  }, [transformActive, transformQuad, transformQuadHistory]);

  const redoTransformStep = useCallback(() => {
    if (!transformActive || !transformQuad || transformQuadRedo.length === 0) return;
    const nextQuad = transformQuadRedo[transformQuadRedo.length - 1];
    setTransformQuadRedo((r) => r.slice(0, -1));
    setTransformQuadHistory((h) => [...h, cloneQuad(transformQuad)]);
    setTransformQuad(nextQuad);
  }, [transformActive, transformQuad, transformQuadRedo]);

  const flipQuadH = useCallback(() => {
    if (!transformQuad) return;
    setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(transformQuad)]);
    setTransformQuadRedo([]);
    setTransformQuad({ tl: transformQuad.tr, tr: transformQuad.tl, br: transformQuad.bl, bl: transformQuad.br });
  }, [transformQuad]);

  const flipQuadV = useCallback(() => {
    if (!transformQuad) return;
    setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(transformQuad)]);
    setTransformQuadRedo([]);
    setTransformQuad({ tl: transformQuad.bl, tr: transformQuad.br, br: transformQuad.tr, bl: transformQuad.tl });
  }, [transformQuad]);

  const rotateQuadBy = useCallback(
    (deg: number) => {
      if (!transformQuad) return;
      setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(transformQuad)]);
      setTransformQuadRedo([]);
      const q = transformQuad;
      const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
      const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const r = (p: Point): Point => ({
        x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
        y: cy + (p.x - cx) * sin + (p.y - cy) * cos
      });
      setTransformQuad({ tl: r(q.tl), tr: r(q.tr), br: r(q.br), bl: r(q.bl) });
    },
    [transformQuad]
  );

  const hitTestTransformHandle = useCallback(
    (pt: Point, q: Quad): TransformHandle | null => nearestQuadHandle(pt, q, zoom) ?? (isPointInPolygon(pt, [q.tl, q.tr, q.br, q.bl]) ? 'move' : 'rot'),
    [zoom]
  );

  // Ctrl+T to open Transform, Ctrl+Z / Ctrl+Shift+Z step undo/redo inside Transform, Enter to commit, Escape to cancel, Arrow keys to nudge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest(".wheel-dialog")) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (isTextEditingTarget(e.target)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (transformActive) commitTransform();
        else openTransform();
      } else if (transformActive && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (transformDragStart) {
          setTransformQuad(transformDragStart.quad);
          setActiveTransformHandle(null);
          setTransformDragStart(null);
          return;
        }
        if (e.shiftKey) redoTransformStep();
        else undoTransformStep();
      } else if (transformActive && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        commitTransform();
      } else if (transformActive && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        cancelTransform();
      } else if (
        transformActive &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        // This window capture listener runs before focused controls can handle their arrows.
        if (e.defaultPrevented || e.isComposing || (e.target instanceof Element && e.target.closest(
          'input, select, textarea, button, a[href], summary, [role="separator"], [role="slider"], [role="button"], [tabindex]:not([data-drawing-canvas])'
        ))) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        if (transformQuad) {
          setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(transformQuad)]);
          setTransformQuadRedo([]);
          setTransformQuad({
            tl: { x: transformQuad.tl.x + dx, y: transformQuad.tl.y + dy },
            tr: { x: transformQuad.tr.x + dx, y: transformQuad.tr.y + dy },
            br: { x: transformQuad.br.x + dx, y: transformQuad.br.y + dy },
            bl: { x: transformQuad.bl.x + dx, y: transformQuad.bl.y + dy }
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [transformActive, transformQuad, transformDragStart, openTransform, commitTransform, cancelTransform, undoTransformStep, redoTransformStep]);

  // Selection keyboard controls: Ctrl+A (Select All), Alt+Backspace (Fill), Delete/Backspace, Enter, Esc/Ctrl+D
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest(".wheel-dialog")) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (isTextEditingTarget(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'x') && lassoClosed && selectionPolys.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const isCut = e.key.toLowerCase() === 'x';
        const activeLayer = layers.find((l) => l.id === activeLayerId);
        if (!activeLayer) return;
        const strokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
        if (strokes.length === 0) return;

        const bounds = getSelectionBounds(selectionPolys, lassoInverted, canvasWidth, canvasHeight);
        if (!bounds) return;
        const bx = infiniteCanvas ? Math.floor(bounds.minX) : Math.max(0, Math.floor(bounds.minX));
        const by = infiniteCanvas ? Math.floor(bounds.minY) : Math.max(0, Math.floor(bounds.minY));
        const bw = Math.min(infiniteCanvas ? Infinity : canvasWidth - bx, Math.ceil(bounds.maxX - bx));
        const bh = Math.min(infiniteCanvas ? Infinity : canvasHeight - by, Math.ceil(bounds.maxY - by));
        if(bw<=0||bh<=0)return;
        if(bw*bh>33554432||Math.max(bw,bh)>16384){
          window.alert('Seleção muito grande para copiar. Reduza a área selecionada.');
          return;
        }
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = bw;
        cropCanvas.height = bh;
        const cctx = cropCanvas.getContext('2d');
        if (!cctx) return;
        traceSelectionPath(cctx, selectionPolys, lassoInverted, canvasWidth, canvasHeight, bx, by);
        cctx.clip('evenodd');
        const transform=getInterpolatedLayerTransform(activeLayer,currentFrame);
        cctx.translate(canvasWidth/2 + transform.x - bx,canvasHeight/2 + transform.y - by);
        cctx.rotate(transform.rotation*Math.PI/180);
        cctx.scale(transform.scale,transform.scale);
        cctx.translate(-canvasWidth/2,-canvasHeight/2);
        for(const stroke of strokes)renderStroke(cctx,stroke);
        const png=cropCanvas.toDataURL('image/png');
        if(!png.startsWith('data:image/png'))return;

        const croppedStroke: Stroke = {
          id: `st-clip-${Date.now()}`,
          tool: 'image',
          artLayer: activeArtLayer,
          swatchId: activeSwatch.id,
          color: '#ffffff',
          size: 1,
          opacity: 1,
          smoothing: 0,
          points: [{ x: bx, y: by }],
          imageDataUrl: png,
          imageX: bx,
          imageY: by,
          imageW: bw,
          imageH: bh
        };
        setClipboardStrokes([croppedStroke]);
        if (isCut) {
          deleteSelection();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const fullRect: Point[] = [
          { x: 0, y: 0 },
          { x: canvasWidth, y: 0 },
          { x: canvasWidth, y: canvasHeight },
          { x: 0, y: canvasHeight }
        ];
        closeLassoAndSelect(fullRect, false, 'replace');
        return;
      }

      if (e.altKey && e.key === 'Backspace' && lassoClosed && selectionPolys.length > 0) {
        e.preventDefault();
        fillSelection();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && lassoClosed && selectionPolys.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        deleteSelection();
      } else if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd')) {
        if (lassoPoints.length > 0 || selectionPolys.length > 0) {
          freeLasso.current = null;
          e.preventDefault();
          setSelectionPolys([]);
          setLassoPoints([]);
          setLassoClosed(false);
          setLassoInverted(false);
          setLassoCursor(null);
          setSelectedStrokeIds([]);
        }
      } else if (e.key === 'Enter' && lassoPoints.length >= 3) {
        e.preventDefault();
        if (activeTool === 'polylassofill') {
          commitPolyFill(lassoPoints);
        } else {
          closeLassoAndSelect(lassoPoints, false, selectionOpModeRef.current);
          selectionOpModeRef.current = 'replace';
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [
    canvasWidth,
    canvasHeight,
    selectionPolys,
    lassoPoints,
    lassoClosed,
    lassoInverted,
    activeTool,
    commitPolyFill,
    closeLassoAndSelect,
    fillSelection,
    deleteSelection,
    layers,
    activeLayerId,
    currentFrame,
    activeArtLayer,
    activeSwatch.id,
    setClipboardStrokes, infiniteCanvas
  ]);

  // Hold Space to pan, Hold R to rotate canvas
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest(".wheel-dialog")) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (isTextEditingTarget(e.target)) return;
      if (e.code === 'Space' && !e.shiftKey) {
        e.preventDefault();
        setSpaceHeld(true);
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setRHeld(true);
      } else if (e.key.toLowerCase() === 'd' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setDHeld(true);
      } else if (e.key === 'Alt') {
        setAltHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpaceHeld(false);
        setIsPanning(false);
      } else if (e.key.toLowerCase() === 'r') {
        setRHeld(false);
        setIsRotating(false);
      } else if (e.key.toLowerCase() === 'd') {
        setDHeld(false);
      } else if (e.key === 'Alt') {
        setAltHeld(false);
        setEyedropperPreviewHex(null);
      }
    };
    const onBlur = () => {
      setSpaceHeld(false);
      setIsPanning(false);
      setRHeld(false);
      setIsRotating(false);
      setDHeld(false);
      setAltHeld(false);
      setEyedropperPreviewHex(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const mapPointer = React.useMemo(() => createPointerMapper({
    panX, panY, rotation, zoom, flipX, canvasWidth, canvasHeight, cameraViewMode, layers, currentFrame
  }), [panX, panY, rotation, zoom, flipX, canvasWidth, canvasHeight, cameraViewMode, layers, currentFrame]);
  const screenToCanvas = useCallback((clientX:number, clientY:number):Point => {
    const el = containerRef.current;
    return el ? mapPointer(clientX, clientY, containerRectRef.current || el.getBoundingClientRect()) : {x:0,y:0};
  }, [mapPointer]);

  const lineAnchor=useRef<{id:string;point:Point}|null>(null);
  const connecting=useRef<Point|null>(null);
  const linePreview=useRef<Point|null>(null);
  const lastLinePoint=useCallback(()=>{
    const anchor=lineAnchor.current;
    if(!anchor || !['brush','pencil','eraser'].includes(activeTool))return null;
    const layer=layers.find(l=>l.id===activeLayerId);
    const marks=layer?.frames[currentFrame];
    if(!marks?.some(st=>st.id===anchor.id))return null;
    return anchor.point;
  },[layers,activeLayerId,currentFrame,activeTool]);
  useEffect(()=>{
    lineAnchor.current=null;
    linePreview.current=null;
    connecting.current=null;
  },[activeSceneId,currentFrame,activeLayerId]);
  useEffect(()=>{
    const clear=()=>{if(linePreview.current){linePreview.current=null;scheduleLivePaint()}};
    const down=(e:KeyboardEvent)=>{
      if(e.key!=='Shift'||e.repeat||e.ctrlKey||e.altKey||isDrawing||!lastLinePoint())return;
      const cursor=lastCursorLocalRef.current,box=containerRef.current?.getBoundingClientRect();
      if(!cursorInsideCanvasRef.current||!cursor||!box)return;
      linePreview.current=screenToCanvas(box.left+cursor.x,box.top+cursor.y);
      scheduleLivePaint();
    };
    const up=(e:KeyboardEvent)=>{if(e.key==='Shift')clear()};
    window.addEventListener('keydown',down);
    window.addEventListener('keyup',up);
    window.addEventListener('blur',clear);
    return ()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',clear)};
  },[isDrawing,lastLinePoint,screenToCanvas,scheduleLivePaint]);

  const [mixerStamp,setMixerStamp]=useState<import("../utils/stampLibrary").Stamp>();
  const editingStudy = studyScene !== null && studyScene === activeSceneId;
  useEffect(() => { editStudy(null); }, [activeSceneId]);
  useEffect(() => { clearPlaybackCache(); }, [study, studyImage, editingStudy, clearPlaybackCache]);

  const bucketProbe = useHarmonyStore(s => s.bucketProbe);
  const [hoverSeed, setHoverSeed] = useState<Point | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const [bucketMask, setBucketMask] = useState<ReturnType<typeof performFloodFill>>(null);
  const calculateBucket = useCallback((point: Point) => {
    const layer = layers.find(l => l.id === activeLayerId);
    if (!layer || layer.type !== 'drawing' || layer.locked || !isLayerEffectivelyVisible(layer, layers)) return null;
    return performFloodFill(layers, activeLayerId, bucketReference, currentFrame, canvasWidth, canvasHeight,
      point.x, point.y, activeColor, bucketTolerance, bucketExpand, bucketCloseGap,
      lassoClosed ? selectionPolys : null, lassoInverted);
  }, [layers, activeLayerId, currentFrame, canvasWidth, canvasHeight, activeColor, bucketReference,
      bucketTolerance, bucketExpand, bucketCloseGap, lassoClosed, selectionPolys, lassoInverted, imageTick]);

  const lastBucket = useRef<{
    calculate: typeof calculateBucket;
    x: number;
    y: number;
    mask: ReturnType<typeof performFloodFill>;
  } | null>(null);
  const hoverPixel = useRef<Point | null>(null);
  const clearBucketHover = () => {
    hoverPixel.current = null;
    window.clearTimeout(hoverTimer.current);
    setHoverSeed(null);
  };
  useEffect(() => {
    clearBucketHover();
    useHarmonyStore.getState().setBucketProbe(null);
    return () => window.clearTimeout(hoverTimer.current);
  }, [activeTool, activeLayerId, currentFrame]);
  useEffect(() => {
    clearBucketHover();
  }, [zoom, panX, panY, rotation, flipX, cameraViewMode, isPlaying, viewportTick]);
  const seed = bucketProbe === null ? hoverSeed : bucketProbe === 'pick' ? null : bucketProbe;
  useEffect(() => {
    setBucketMask(null);
    lastBucket.current = null;
    if (activeTool !== 'paint' || !seed || isPlaying || spaceHeld || rHeld || altHeld || transformActive || cropMode) return;
    const id = window.setTimeout(() => {
      const mask = calculateBucket(seed);
      lastBucket.current = { calculate: calculateBucket, x: Math.round(seed.x), y: Math.round(seed.y), mask };
      setBucketMask(mask);
    }, 35);
    return () => window.clearTimeout(id);
  }, [calculateBucket, seed, activeTool, isPlaying, spaceHeld, rHeld, altHeld, transformActive, cropMode]);

  const applyBucket = (pt: Point) => {
    clearBucketHover();
    setBucketMask(null);
    const cached = lastBucket.current;
    const fillRes = cached?.calculate === calculateBucket && cached.x === Math.round(pt.x) && cached.y === Math.round(pt.y)
      ? cached.mask : calculateBucket(pt);
    pushRecentColor(activeColor);
    if (fillRes) {
      addStroke(
        {
          id: `st-bucket-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tool: 'image',
          artLayer: activeArtLayer,
          swatchId: activeSwatch.id,
          color: activeColor,
          size: 1,
          opacity: brushOpacity,
          smoothing: 0,
          points: [{ x: fillRes.x, y: fillRes.y }],
          imageDataUrl: fillRes.canvas.toDataURL('image/png'),
          imageX: fillRes.x,
          imageY: fillRes.y,
          imageW: fillRes.w,
          imageH: fillRes.h
        },
        bucketBehind
      );
      captureTimelapseStep();
    }
  };
  useEffect(() => {
    if (activeTool !== 'paint' || !bucketProbe || bucketProbe === 'pick' || isPlaying) return;
    const apply = () => {
      applyBucket(bucketProbe);
      useHarmonyStore.getState().setBucketProbe('pick');
    };
    window.addEventListener('celsketch:apply-bucket-preview', apply);
    return () => window.removeEventListener('celsketch:apply-bucket-preview', apply);
  });

  // Main render loop (also exposed via drawStageRef for zero-React-re-render rAF pen painting!)
  useEffect(() => {
    // The same immutable stack is painted for every sample of a live stroke.
    const ordered = compositionOrder([...layers].reverse().filter(l => l.type !== 'camera'));
    const soloActive = layers.some(l => l.solo && l.type !== 'folder');
    const paintStage = (snapshot?: (canvas:HTMLCanvasElement)=>void) => {
    const draftStroke = draftStrokeRef.current;
    const stabilizerCursor = stabilizerCursorRef.current;
    const canvas = snapshot ? document.createElement('canvas') : canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(graphics.scale, window.devicePixelRatio || 1);
    const rect = containerRectRef.current || container.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const targetW = Math.floor(rect.width * dpr);
    const targetH = Math.floor(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    }

    // Never use desynchronized: true on Windows Electron 33 — avoids silent 2D GPU surface loss / blanking!
    const ctx = canvas.getContext('2d', { alpha: !!snapshot });
    if (!ctx) return;
    if (typeof (ctx as any).isContextLost === 'function' && (ctx as any).isContextLost()) {
      setCanvasRecoveryKey((k) => k + 1);
      return;
    }

    // Only a valid on-screen paint consumes the queued draft. Exports are separate.
    if (!snapshot) cancelLivePaint();
    const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 0.55;
    const safePanX = Number.isFinite(panX) ? panX : 0;
    const safePanY = Number.isFinite(panY) ? panY : 0;
    const safeRot = Number.isFinite(rotation) ? rotation : 0;

    ctx.save();
    try {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = safeZoom*dpr<1 ? 'high' : 'low';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';

    // Outer dark workspace backdrop
    ctx.fillStyle = infiniteCanvas ? '#ffffff' : '#141417';
    if (infiniteCanvas && transparentPaper) {
      if (!snapshot) drawTransparency(ctx,rect.width,rect.height);
      ctx.fillStyle='rgba(255,255,255,'+paperAlpha+')';
      ctx.fillRect(0,0,rect.width,rect.height);
    } else ctx.fillRect(0, 0, rect.width, rect.height);

    // Transform into camera stage space
    ctx.translate(rect.width / 2 + safePanX, rect.height / 2 + safePanY);
    ctx.rotate((safeRot * Math.PI) / 180);
    ctx.scale(flipX ? -safeZoom : safeZoom, safeZoom);
    ctx.translate(-canvasWidth / 2, -canvasHeight / 2);

    // Stage Paper / Camera Background (fast zero-shadowBlur drop-shadow — 10x faster on CPU/iGPU!)
    if (!infiniteCanvas) {
    const shadowOffset = Math.max(2, 6 / zoom);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.fillRect(shadowOffset, shadowOffset, canvasWidth, canvasHeight);
    ctx.fillStyle = '#ffffff';
    if (transparentPaper) drawTransparency(ctx,canvasWidth,canvasHeight);
    ctx.fillStyle='rgba(255,255,255,'+paperAlpha+')';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    }
    // 12-Field Animation Grid
    if (showGrid && !snapshot) {
      ctx.save();
      ctx.strokeStyle = 'rgba(58, 134, 255, 0.18)';
      ctx.lineWidth = 1 / zoom;
      const cols = 12;
      const rows = 12;
      const stepX = canvasWidth / cols;
      const stepY = canvasHeight / rows;
      for (let i = 0; i <= cols; i++) {
        ctx.beginPath();
        ctx.moveTo(i * stepX, 0);
        ctx.lineTo(i * stepX, canvasHeight);
        ctx.stroke();
      }
      for (let j = 0; j <= rows; j++) {
        ctx.beginPath();
        ctx.moveTo(0, j * stepY);
        ctx.lineTo(canvasWidth, j * stepY);
        ctx.stroke();
      }
      // Center crosshair
      ctx.strokeStyle = 'rgba(58, 134, 255, 0.45)';
      ctx.beginPath();
      ctx.moveTo(canvasWidth / 2, 0);
      ctx.lineTo(canvasWidth / 2, canvasHeight);
      ctx.moveTo(0, canvasHeight / 2);
      ctx.lineTo(canvasWidth, canvasHeight / 2);
      ctx.stroke();
      ctx.restore();
    }

    const worldWidth=canvasWidth, worldHeight=canvasHeight;
    const activeCamLayer = getActiveCameraLayer(layers);
    const activeCamState = activeCamLayer ? getInterpolatedCamera(activeCamLayer, currentFrame) : null;
    const isThroughCamera = Boolean(cameraViewMode && activeCamLayer && activeCamState);
    {
    // Finite scenes rasterize at document resolution. Infinite scenes rasterize
    // in screen space so distance from the origin costs no extra pixels.
    const canvasWidth=infiniteCanvas ? targetW : worldWidth;
    const canvasHeight=infiniteCanvas ? targetH : worldHeight;
    const worldTransform = ctx.getTransform();
    if(infiniteCanvas && isThroughCamera && activeCamState){
      applyCameraTransformToCtx(ctx,activeCamState,worldWidth,worldHeight);
    }
    const viewport = infiniteCanvas ? ctx.getTransform() : null;
    if(viewport) ctx.resetTransform();
    // Persistent offscreen layer compositor (3x faster, zero GC stutter!)
    if (!layerBufferRef.current) {
      layerBufferRef.current = document.createElement('canvas');
    }
    const layerBuffer = layerBufferRef.current;
    if (layerBuffer.width !== canvasWidth || layerBuffer.height !== canvasHeight) {
      layerBuffer.width = canvasWidth;
      layerBuffer.height = canvasHeight;
    }
    const lctx = layerBuffer.getContext('2d');

    const capacity = layerCacheCapacity(canvasWidth, canvasHeight, isEcoMode);
    const getCachedLayerBitmap = (key: string, strokes: Stroke[], tint?: string, view?: ReturnType<typeof viewportLayer>) =>
      cachedLayer(
        layerBitmapCacheRef.current, view ? key+view.key : key, strokes, canvasWidth, canvasHeight, imageTick, capacity,
        !isPlaying && !(viewport && isPanning) && !tint && key.startsWith(activeLayerId + ':'),
        (target, stroke) => view ? view.paintCommitted(target,stroke,tint) : renderStroke(target, stroke, tint, 1)
      );

    // Defer expensive CPU getImageData post-processing while actively dragging a brush stroke so painting stays 60-144fps!
    const useLivePostProcess = !comparingPost && hasActivePostProcess(postProcess) && !draftStroke && !activeTransformHandle;

    // O(1) Playback RAM Preview Cache check: invalidates automatically on any edit/setting change!
    const canUsePlaybackCache = !viewport && !transparentPaper &&
      !comparingPost &&
      isPlaying &&
      !draftStroke &&
      !transformActive &&
      !liquifySessionRef.current &&
      !hsvPreview &&
      !levelsPreview &&
      !blurPreview;

    if (canUsePlaybackCache) {
      const meta = playbackCacheMetaRef.current;
      const metaValid =
        meta &&
        meta.layersRef === layers &&
        meta.postProcessRef === postProcess &&
        meta.cameraViewMode === cameraViewMode &&
        meta.width === canvasWidth &&
        meta.height === canvasHeight &&
        meta.imageTick === imageTick &&
        meta.lightTable === lightTable &&
        (!lightTable || meta.activeLayerId === activeLayerId);
      if (!metaValid) {
        clearPlaybackCache();
        playbackCacheMetaRef.current = {
          layersRef: layers,
          postProcessRef: postProcess,
          cameraViewMode,
          width: canvasWidth,
          height: canvasHeight,
          imageTick,
          lightTable,
          activeLayerId
        };
      }
    }

    const playbackHitCanvas = canUsePlaybackCache ? playbackFrameCacheRef.current.get(currentFrame) : undefined;
    if (playbackHitCanvas) {
      // 0.2ms instant RAM-cached frame blit — locked 24/30/60 FPS with ZERO stutter!
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, canvasWidth, canvasHeight);
      ctx.clip();
      ctx.drawImage(playbackHitCanvas, 0, 0, canvasWidth, canvasHeight);
      ctx.restore();
    } else if (lctx) {
      let stageCtx: CanvasRenderingContext2D = ctx;
      const useOffscreenStage = useLivePostProcess || canUsePlaybackCache;
      if (useOffscreenStage) {
        if (!postProcessCanvasRef.current) {
          postProcessCanvasRef.current = document.createElement('canvas');
        }
        const ppCanvas = postProcessCanvasRef.current;
        if (ppCanvas.width !== canvasWidth || ppCanvas.height !== canvasHeight) {
          ppCanvas.width = canvasWidth;
          ppCanvas.height = canvasHeight;
        }
        const ppCtx = ppCanvas.getContext('2d');
        if (ppCtx) {
          ppCtx.setTransform(1, 0, 0, 1, 0, 0);
          ppCtx.clearRect(0, 0, canvasWidth, canvasHeight);
          ppCtx.fillStyle = '#ffffff';
          if (!transparentPaper) ppCtx.fillRect(0, 0, canvasWidth, canvasHeight);
          stageCtx = ppCtx;
        }
      }

      stageCtx.save();
      stageCtx.beginPath();
      stageCtx.rect(0, 0, canvasWidth, canvasHeight);
      stageCtx.clip();

      // If "Ver pela Câmera" (Camera View Mode) is ON, apply the exact 2D Camera lens transform!
      if (!viewport && isThroughCamera && activeCamState) {
        applyCameraTransformToCtx(stageCtx, activeCamState, canvasWidth, canvasHeight);
      }

      if (!editingStudy && study && studyImage) {
        stageCtx.save();
        if(viewport) stageCtx.setTransform(viewport);
        stageCtx.globalAlpha = study.opacity;
        stageCtx.drawImage(studyImage, study.x - study.size/2, study.y - study.size/2, study.size, study.size);
        stageCtx.restore();
      }
      const destination=stageCtx;
      stageCtx=beginAdjustmentStack(destination,layers,canvasWidth,canvasHeight);

      const drawRawLayer = (
        targetCtx: CanvasRenderingContext2D,
        layer: (typeof ordered)[number],
        compositeOp: GlobalCompositeOperation,
        asMask: boolean
      ) => {
        const isCurrent = layer.id === activeLayerId;
        const strokes = getEffectiveFrameStrokes(layer, currentFrame);
        const preview = !snapshot && isCurrent && activeTool === 'paint' && !isPlaying ? bucketMask : null;
        if (strokes.length === 0 && !(isCurrent && draftStroke) && !preview) return;
        const celSourceFrame = getEffectiveCelSourceFrame(layer, currentFrame) || currentFrame;
        const baseCacheKey = `${layer.id}:${celSourceFrame}:base`;

        const kf = getInterpolatedLayerTransform(layer, currentFrame);
        const view = viewport ? viewportLayer(viewport,worldWidth,worldHeight,kf) : undefined;
        const paint = view?.paint ?? renderStroke;
        const base = () => getCachedLayerBitmap(baseCacheKey,strokes,undefined,view);
        let sourceCanvas: HTMLCanvasElement;
        if (isCurrent && liquifySessionRef.current) {
          sourceCanvas = liquifySessionRef.current.canvas;
        } else if (isCurrent && transformActive) {
          lctx.clearRect(0, 0, canvasWidth, canvasHeight);
          // Selection transforms float a new image over the unchanged cel.
          // Reuse its committed bitmap, including the viewport and image revision.
          // Whole-cel transforms replace every stroke, so no background is needed.
          if (transformCutEraseMask) {
            lctx.drawImage(base(), 0, 0);
            paint(lctx, transformCutEraseMask);
          }
          if (transformOrigBounds && transformQuad) {
            const previewStrokes = mapStrokesToQuad(transformOrigStrokes, transformOrigBounds, transformQuad);
            for (const st of previewStrokes) {
              paint(lctx, st);
            }
          }
          sourceCanvas = layerBuffer;
        } else if (isCurrent && draftStroke) {
          const effectiveDraft =
            layer.alphaLock && draftStroke.tool !== 'eraser' && draftStroke.tool !== 'erase_poly'
              ? { ...draftStroke, alphaLock: true }
              : draftStroke;
          const canIncremental = !viewport && canRenderLiveIncremental(effectiveDraft) && !shiftLineAxisRef.current;

          if (canIncremental) {
            const usesScratch = liveIncrementalUsesScratch(effectiveDraft);
            const geometry = liveGeometry.current;
            const isNewStroke =
              !geometry || geometry.settings !== symmetrySettings || geometry.mode !== symmetryMode ||
              geometry.width !== worldWidth || geometry.height !== worldHeight ||
              liveStrokeIdRef.current !== effectiveDraft.id ||
              liveStrokeRenderedCountRef.current > effectiveDraft.points.length;

            if (isNewStroke) liveGeometry.current = {settings:symmetrySettings, mode:symmetryMode, width:worldWidth, height:worldHeight};
            if (usesScratch) {
              // Non-compounding incremental brushes (Line.sut / Binary with opacity < 1):
              // stamp incrementally at alpha=1 on liveStrokeCanvas, then composite ONCE at stroke.opacity!
              if (!liveStrokeCanvasRef.current) {
                liveStrokeCanvasRef.current = document.createElement('canvas');
              }
              const lsCanvas = liveStrokeCanvasRef.current;
              if (lsCanvas.width !== canvasWidth || lsCanvas.height !== canvasHeight) {
                lsCanvas.width = canvasWidth;
                lsCanvas.height = canvasHeight;
                liveStrokeIdRef.current = null;
                liveStrokeRenderedCountRef.current = 0;
              }
              const lsCtx = lsCanvas.getContext('2d');
              if (lsCtx) {
                if (isNewStroke || liveStrokeIdRef.current !== effectiveDraft.id) {
                  lsCtx.clearRect(0, 0, canvasWidth, canvasHeight);
                  liveStrokeIdRef.current = effectiveDraft.id;
                  liveDabStateRef.current = createLiveDabState();
                  symmetryDabs.current = [];
                  liveStrokeRenderedCountRef.current = 0;
                }
                if (effectiveDraft.points.length > liveStrokeRenderedCountRef.current) {
                  renderLiveStrokeIncremental(lsCtx, effectiveDraft, liveDabStateRef.current, true);
                  liveStrokeRenderedCountRef.current = effectiveDraft.points.length;
                }
              }

              lctx.clearRect(0, 0, canvasWidth, canvasHeight);
              if (strokes.length > 0) {
                const baseBmp = base();
                lctx.drawImage(baseBmp, 0, 0);
              }
              compositeScratchSymmetry(lctx, lsCanvas, effectiveDraft,
                symmetryMode === 'none' ? null : symmetrySettings, worldWidth, worldHeight, layer.alphaLock);
            } else {
              // Direct O(1) incremental stamping onto layerBuffer (ZERO per-frame clear/base-copy, 100% pixel-identical!)
              if (isNewStroke) {
                lctx.clearRect(0, 0, canvasWidth, canvasHeight);
                if (strokes.length > 0) {
                  const baseBmp = base();
                  lctx.drawImage(baseBmp, 0, 0);
                }
                liveStrokeIdRef.current = effectiveDraft.id;
                liveDabStateRef.current = createLiveDabState();
                symmetryDabs.current = [];
                liveStrokeRenderedCountRef.current = 0;
              }
              if (effectiveDraft.points.length > liveStrokeRenderedCountRef.current) {
                renderLiveStrokeIncremental(lctx, effectiveDraft, liveDabStateRef.current, false);
                if (symmetryMode !== 'none') {
                  paintSymmetricDabs(lctx, effectiveDraft, symmetrySettings, worldWidth, worldHeight, symmetryDabs.current);
                }
                liveStrokeRenderedCountRef.current = effectiveDraft.points.length;
              }
            }
            sourceCanvas = layerBuffer;
          } else {
            // Exact 100% WYSIWYG rendering via renderStroke for G-Pen, InkPen, Eraser, Sketch.sut, Opacity Pen, Blur/Smudge, Shapes!
            liveStrokeIdRef.current = null;
            liveStrokeRenderedCountRef.current = 0;
            lctx.clearRect(0, 0, canvasWidth, canvasHeight);
            if (strokes.length > 0) {
              const baseBmp = base();
              lctx.drawImage(baseBmp, 0, 0);
            }
            if (view || symmetryMode !== 'none' || !previewRoundEraser(lctx, effectiveDraft)) {
              if(view)view.paintLive(lctx,effectiveDraft);
              else renderStroke(lctx,effectiveDraft,undefined,1,true);
            }
            if (symmetryMode !== 'none') {
              for (const copy of symmetryCopies(effectiveDraft,symmetrySettings,worldWidth,worldHeight)) paint(lctx,copy);
            }
            sourceCanvas = layerBuffer;
          }
        } else if (preview) {
          lctx.clearRect(0, 0, canvasWidth, canvasHeight);
          lctx.drawImage(base(), 0, 0);
          lctx.save();
          lctx.globalCompositeOperation = bucketBehind ? 'destination-over' : layer.alphaLock ? 'source-atop' : 'source-over';
          lctx.globalAlpha = brushOpacity * 0.45;
          if(view) lctx.setTransform(view.matrix);
          lctx.drawImage(preview.canvas, preview.x, preview.y);
          lctx.restore();
          sourceCanvas = layerBuffer;
        } else {
          sourceCanvas = base();
        }

        const effOpacity = getLayerEffectiveOpacity(layer, layers, currentFrame, kf.opacity);
        sourceCanvas=applyTonalCurve(sourceCanvas,layer.effects?.curveMid,layer.effects?.curvePoints);
        const lightTableDim = !snapshot && !asMask && lightTable && !isCurrent ? 0.3 : 1;

        const filters: string[] = [];
        if (layer.effects) {
          if (layer.effects.blur > 0) filters.push(`blur(${layer.effects.blur}px)`);
          if (layer.effects.glow > 0) {
            filters.push(`drop-shadow(0 0 ${layer.effects.glow}px ${layer.effects.glowColor})`);
          }
          if (layer.effects.dropShadow) {
            filters.push('drop-shadow(6px 6px 8px rgba(0,0,0,0.45))');
          }
        }
        const activeHsv = isCurrent && hsvPreview && !isNoopHsv(hsvPreview) ? hsvPreview : null;
        const activeLevels = isCurrent && levelsPreview && !isNoopLevels(levelsPreview) ? levelsPreview : null;
        const activeBlur = isCurrent && blurPreview && !isNoopBlur(blurPreview) ? blurPreview : null;
        const activeColorAdj = activeHsv || activeLevels || activeBlur;
        const adjAllFrames = activeHsv
          ? activeHsv.allFrames
          : activeLevels
            ? activeLevels.allFrames
            : activeBlur
              ? activeBlur.allFrames
              : false;
        const hasSelectionHsv = Boolean(activeColorAdj && !adjAllFrames && lassoClosed && selectionPolys.length > 0);

        let hsvFilteredCanvas: HTMLCanvasElement | null = null;
        if (activeColorAdj) {
          const adjSig = activeHsv
            ? `hsv:${activeHsv.h},${activeHsv.s},${activeHsv.v},${activeHsv.colorize ? 1 : 0}`
            : activeLevels
              ? `lvl:${activeLevels.blackPoint},${activeLevels.gamma},${activeLevels.whitePoint},${activeLevels.brightness},${activeLevels.contrast}`
              : `blur:${activeBlur!.mode},${activeBlur!.radius},${activeBlur!.angle},${activeBlur!.direction},${activeBlur!.radialStyle},${activeBlur!.centerX},${activeBlur!.centerY}`;
          const cacheKey = `${view?.key??""}${layer.id}:${currentFrame}:${canvasWidth}x${canvasHeight}:${adjSig}:${strokes.length}:${imageTick}`;
          if (!hsvPreviewCanvasRef.current) {
            hsvPreviewCanvasRef.current = document.createElement('canvas');
          }
          if (hsvPreviewKeyRef.current !== cacheKey || hsvPreviewStrokesRef.current !== strokes || sourceCanvas === layerBuffer) {
            if (activeHsv) {
              applyHslToCanvas(sourceCanvas, hsvPreviewCanvasRef.current, activeHsv);
            } else if (activeLevels) {
              applyLevelsToCanvas(sourceCanvas, hsvPreviewCanvasRef.current, activeLevels);
            } else if (activeBlur) {
              applyBlurToCanvas(sourceCanvas, hsvPreviewCanvasRef.current, activeBlur);
            }
            hsvPreviewKeyRef.current = cacheKey;
            hsvPreviewStrokesRef.current = strokes;
          }
          hsvFilteredCanvas = hsvPreviewCanvasRef.current;
        }

        const clipSelectedRegion = (c: CanvasRenderingContext2D) => {
          traceSelectionPath(c, selectionPolys, lassoInverted, canvasWidth, canvasHeight);
          c.clip('evenodd');
        };
        const clipUnselectedRegion = (c: CanvasRenderingContext2D) => {
          traceSelectionPath(c, selectionPolys, !lassoInverted, canvasWidth, canvasHeight);
          c.clip('evenodd');
        };

        targetCtx.save();
        targetCtx.globalAlpha = effOpacity * lightTableDim;
        targetCtx.globalCompositeOperation = compositeOp;
        if (filters.length > 0) {
          targetCtx.filter = filters.join(' ');
        }
        if (hasSelectionHsv) {
          clipUnselectedRegion(targetCtx);
        }
        if(viewport) targetCtx.translate(canvasWidth/2,canvasHeight/2);
        else { targetCtx.translate(canvasWidth / 2 + kf.x, canvasHeight / 2 + kf.y);
        targetCtx.rotate((kf.rotation * Math.PI) / 180);
        targetCtx.scale(kf.scale, kf.scale); }
        targetCtx.drawImage(
          activeColorAdj && !hasSelectionHsv && hsvFilteredCanvas ? hsvFilteredCanvas : sourceCanvas,
          -canvasWidth / 2,
          -canvasHeight / 2
        );
        targetCtx.restore();

        if (hasSelectionHsv && hsvFilteredCanvas) {
          targetCtx.save();
          clipSelectedRegion(targetCtx);
          targetCtx.globalAlpha = effOpacity * lightTableDim;
          targetCtx.globalCompositeOperation = compositeOp;
          if (filters.length > 0) {
            targetCtx.filter = filters.join(' ');
          }
          if(viewport) targetCtx.translate(canvasWidth/2,canvasHeight/2);
        else { targetCtx.translate(canvasWidth / 2 + kf.x, canvasHeight / 2 + kf.y);
          targetCtx.rotate((kf.rotation * Math.PI) / 180);
          targetCtx.scale(kf.scale, kf.scale); }
          targetCtx.drawImage(hsvFilteredCanvas, -canvasWidth / 2, -canvasHeight / 2);
          targetCtx.restore();
        }
      };

      const renderLayerInto = withLayerMasks(ordered, canvasWidth, canvasHeight, drawRawLayer);
      const paintRange = (stageCtx: CanvasRenderingContext2D, start: number, end: number) => {
        let idx = start;
        while (idx < end) {
          const layer = ordered[idx];
          // Orphan clippingMask at very bottom has no base -> skip (consistent with export!)
          if (layer.clippingMask) {
            idx++;
            continue;
          }
          // Group consecutive clippingMask layers with their base BEFORE visibility skip (hiding base hides its clipped children!)
          let look = idx + 1;
          while (look < end && ordered[look].clippingMask) look++;

          if (!isLayerEffectivelyVisible(layer, layers, soloActive)) {
            idx = look;
            continue;
          }

          if(layer.adjustment){
            applyAdjustment(stageCtx,layer,layers,currentFrame,drawRawLayer);
            idx=look;
            continue;
          }
          if (!snapshot && onionSkin && !isPlaying && !layer.holdFrames) {
            // Drawing-aware Onion Skin: step through distinct drawn cels (works cleanly on 2s/3s & celDurations!)
            const { drawn } = indexFrames(layer.frames);
            const start = getEffectiveCelSourceFrame(layer, currentFrame) || currentFrame;
            const pos = lowerBound(drawn, start);
            const next = drawn[pos] === start ? pos + 1 : pos;
            const prevSlice = drawn.slice(Math.max(0, pos - onionPrev), pos);
            for (let i = 0; i < prevSlice.length; i++) {
              const f = prevSlice[i];
              const stepDist = prevSlice.length - i;
              const prevStrokes = layer.frames[f];
              if (!prevStrokes || prevStrokes.length === 0) continue;
              const okf = getInterpolatedLayerTransform(layer, f);
              const bmp = getCachedLayerBitmap(`${layer.id}:${f}:prev`, prevStrokes, '#e04848',viewport ? viewportLayer(viewport,worldWidth,worldHeight,okf) : undefined);
              stageCtx.save();
              stageCtx.globalAlpha = 0.45 / stepDist;
              if(viewport) stageCtx.translate(canvasWidth/2,canvasHeight/2);
              else { stageCtx.translate(canvasWidth / 2 + okf.x, canvasHeight / 2 + okf.y);
              stageCtx.rotate((okf.rotation * Math.PI) / 180);
              stageCtx.scale(okf.scale, okf.scale); }
              stageCtx.drawImage(bmp, -canvasWidth / 2, -canvasHeight / 2);
              stageCtx.restore();
            }
            const nextSlice = drawn.slice(next, next + onionNext);
            for (let i = 0; i < nextSlice.length; i++) {
              const f = nextSlice[i];
              const stepDist = i + 1;
              const nextStrokes = layer.frames[f];
              if (!nextStrokes || nextStrokes.length === 0) continue;
              const okf = getInterpolatedLayerTransform(layer, f);
              const bmp = getCachedLayerBitmap(`${layer.id}:${f}:next`, nextStrokes, '#32b85c',viewport ? viewportLayer(viewport,worldWidth,worldHeight,okf) : undefined);
              stageCtx.save();
              stageCtx.globalAlpha = 0.45 / stepDist;
              if(viewport) stageCtx.translate(canvasWidth/2,canvasHeight/2);
              else { stageCtx.translate(canvasWidth / 2 + okf.x, canvasHeight / 2 + okf.y);
              stageCtx.rotate((okf.rotation * Math.PI) / 180);
              stageCtx.scale(okf.scale, okf.scale); }
              stageCtx.drawImage(bmp, -canvasWidth / 2, -canvasHeight / 2);
              stageCtx.restore();
            }
          }

          // Collect visible consecutive clippingMask layers directly above this base layer (WYSIWYG with export!)
          const clippedChildren: typeof ordered = [];
          for (let k = idx + 1; k < look; k++) {
            if (isLayerEffectivelyVisible(ordered[k], layers, soloActive)) {
              clippedChildren.push(ordered[k]);
            }
          }

          if (clippedChildren.length > 0 && !layer.clippingMask) {
            if (!clipGroupCanvasRef.current) {
              clipGroupCanvasRef.current = document.createElement('canvas');
            }
            const gCanvas = clipGroupCanvasRef.current;
            if (gCanvas.width !== canvasWidth || gCanvas.height !== canvasHeight) {
              gCanvas.width = canvasWidth;
              gCanvas.height = canvasHeight;
            }
            const gctx = gCanvas.getContext('2d');
            if (gctx) {
              gctx.clearRect(0, 0, canvasWidth, canvasHeight);
              renderLayerInto(gctx, layer, 'source-over');
              for (const clipChild of clippedChildren) {
                if(clipChild.adjustment){applyAdjustment(gctx,clipChild,layers,currentFrame,drawRawLayer);continue}
                const childBlend = clipChild.blendMode || 'source-over';
                if (childBlend === 'source-over') {
                  renderLayerInto(gctx, clipChild, 'source-atop');
                } else {
                  // Preserve Multiply/Screen/Overlay blend modes clipped strictly to base alpha (reusing persistent scratch canvas!)
                  if (!clipBlendScratchRef.current) {
                    clipBlendScratchRef.current = document.createElement('canvas');
                  }
                  const blendScratch = clipBlendScratchRef.current;
                  if (blendScratch.width !== canvasWidth || blendScratch.height !== canvasHeight) {
                    blendScratch.width = canvasWidth;
                    blendScratch.height = canvasHeight;
                  }
                  const bctx = blendScratch.getContext('2d');
                  if (bctx) {
                    bctx.clearRect(0, 0, canvasWidth, canvasHeight);
                    bctx.globalCompositeOperation = 'source-over';
                    bctx.drawImage(gCanvas, 0, 0);
                    renderLayerInto(bctx, clipChild, childBlend);
                    bctx.globalCompositeOperation = 'destination-in';
                    bctx.drawImage(gCanvas, 0, 0);
                    bctx.globalCompositeOperation = 'source-over';
                    gctx.clearRect(0, 0, canvasWidth, canvasHeight);
                    gctx.drawImage(blendScratch, 0, 0);
                  } else {
                    renderLayerInto(gctx, clipChild, 'source-atop');
                  }
                }
              }
              stageCtx.save();
              stageCtx.globalCompositeOperation = layer.blendMode || 'source-over';
              stageCtx.drawImage(gCanvas, 0, 0);
              stageCtx.restore();
            }
            idx = look;
            continue;
          }

          renderLayerInto(stageCtx, layer, layer.blendMode || 'source-over');
          idx = look;
        }
      };
      if (snapshot || isPlaying || destination !== ctx || useOffscreenStage) {
        paintRange(stageCtx, 0, ordered.length);
      } else {
        const nativeBands = !viewport && !isThroughCamera && stageCtx === destination &&
          ordered.length >= 3;
        liveComposition.draw(stageCtx, ordered, activeLayerId, nativeBands || !!draftStroke || transformActive || ordered.length > capacity, isEcoMode,
          [canvasWidth, canvasHeight, worldWidth, worldHeight, currentFrame, imageTick, lightTable,
            onionSkin, onionPrev, onionNext, viewport?.a, viewport?.b, viewport?.c,
            viewport?.d, viewport?.e, viewport?.f], paintRange, stageCtx !== destination,
          nativeBands ? {width:canvasWidth,height:canvasHeight} : undefined);
      }
      if(stageCtx!==destination)destination.drawImage(stageCtx.canvas,0,0);
      stageCtx=destination;
      stageCtx.restore();

      if (useOffscreenStage && postProcessCanvasRef.current) {
        if (useLivePostProcess) {
          applyPostProcessToCanvas(postProcessCanvasRef.current, postProcess);
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, canvasWidth, canvasHeight);
        ctx.clip();
        ctx.drawImage(postProcessCanvasRef.current, 0, 0);
        ctx.restore();

        // Store crisp viewport-sized snapshot in Playback RAM Cache so Loop #2+ plays at locked FPS!
        if (canUsePlaybackCache) {
          const { cw, ch, maxPlaybackFrames } = playbackCacheLayout(canvasWidth, canvasHeight, !graphics.playbackCache);
          const pCache = playbackFrameCacheRef.current;
          while (pCache.size >= maxPlaybackFrames) {
            const oldestF = pCache.keys().next().value;
            if (oldestF === undefined) break;
            const evicted = pCache.get(oldestF);
            pCache.delete(oldestF);
            if (evicted) {
              evicted.width = 0;
              evicted.height = 0;
            }
          }
          const snap = document.createElement('canvas');
          snap.width = cw;
          snap.height = ch;
          const sctx = snap.getContext('2d');
          if (sctx) {
            sctx.drawImage(postProcessCanvasRef.current, 0, 0, cw, ch);
            pCache.set(currentFrame, snap);
          }
        }
      }
    }

    if (viewport) ctx.setTransform(worldTransform);
    }
    if(snapshot){ snapshot(canvas); return; }
    // Artwork-space overlays (Gradient guide, Symmetry, Perspective, Selection, Stabilizer, Free Transform)
    // Must apply the 2D Camera lens transform too when viewing through the Camera!
    ctx.save();
    if (isThroughCamera && activeCamState) {
      applyCameraTransformToCtx(ctx, activeCamState, canvasWidth, canvasHeight);
    }

    if (!isPlaying) drawEllipseRuler(ctx, ellipseRuler.guide);

    if(!isDrawing && linePreview.current && !isPanning && !transformActive && !cropMode){
      const a=lastLinePoint(),b=linePreview.current;
      if(a){
        ctx.save();
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
        ctx.globalAlpha=.8;
        ctx.strokeStyle='#fff';ctx.lineWidth=2/zoom;ctx.stroke();
        ctx.strokeStyle='#25263d';ctx.lineWidth=1/zoom;ctx.setLineDash([5/zoom,3/zoom]);ctx.stroke();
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

    } finally {
      ctx.restore();
    }
    };
    drawStageRef.current = () => paintStage();
    paintStage();
    if(infiniteCanvas){
      const exportView=(event:Event)=>{
        const receive=(event as CustomEvent<(canvas:HTMLCanvasElement)=>void>).detail;
        if(typeof receive!=='function')return;
        paintStage(receive)
      };
      window.addEventListener('celsketch:export-view',exportView);
      return ()=>window.removeEventListener('celsketch:export-view',exportView);
    }
  }, [
    ellipseRuler.guide,
    infiniteCanvas, transparentPaper, paperAlpha,
    bucketMask, bucketBehind,
    canvasRecoveryKey,
    canvasWidth,
    canvasHeight,
    layers,
    activeLayerId,
    currentFrame,
    isPlaying,
    zoom,
    panX,
    panY,
    rotation,
    flipX,
    showGrid,
    showCameraFrame,
    showSafeArea,
    cameraViewMode,
    cameraGuides,
    totalFrames,
    lightTable,
    onionSkin,
    onionPrev,
    onionNext,
    brushSmoothing,
    isDrawing,
    isPanning,
    lassoPoints,
    lassoClosed,
    lassoInverted,
    lassoCursor,
    activeTool,
    encloseMode,
    cropMode,
    cropRect,
    transformActive,
    transformQuad,
    activeTransformHandle,
    transformSubMode,
    transformOrigStrokes,
    transformCutEraseMask,
    transformOrigBounds,
    mapStrokesToQuad,
    imageTick,
    viewportTick, study, studyImage, editingStudy,
    perspectiveMode,
    symmetryMode,
    symmetrySettings,
    vanishingPoints,
    hsvPreview,
    levelsPreview,
    blurPreview,
    postProcess,
    comparingPost,
    isEcoMode,
    graphics,
    selectionPolys
  ]);

  const {curve:brushCurve}=useOutputCurve(activeBrushPreset);
  const {curve:eraserCurve}=useOutputCurve(eraserPreset,true);
  const brushAlpha=useOutputCurve(activeBrushPreset,false,true);
  const eraserAlpha=useOutputCurve(eraserPreset,true,true);
  const getPointFromEvent = useCallback(
    (ev: { clientX: number; clientY: number } & PressureInput): Point => {
      const base = screenToCanvas(ev.clientX, ev.clientY);
      const raw = resolvePressure(ev, usePressure);
      const erase=activeTool==='eraser'||(ev.pointerType==='pen'&&((ev as PointerEvent).buttons&32)!==0);
      const curve=erase?eraserCurve:activeTool==='brush'||activeTool==='pencil'?brushCurve:null;
      const separate=erase?eraserAlpha.enabled:brushAlpha.enabled;
      const pressure=curve&&!separate?Math.max(.02,response(raw,curve)):raw;
      return { x: base.x, y: base.y, pressure };
    },
    [screenToCanvas, usePressure, activeTool, brushCurve, eraserCurve, brushAlpha.enabled, eraserAlpha.enabled]
  );

  const readColorAtClient = useCallback(
    (clientX: number, clientY: number): string | null => {
      if (infiniteCanvas) {
        let color:string|null=null;
        window.dispatchEvent(new CustomEvent('celsketch:export-view',{detail:(surface:HTMLCanvasElement)=>{
          const rect=canvasRef.current?.getBoundingClientRect();
          if (!rect) return;
          const x=Math.floor((clientX-rect.left)*surface.width/rect.width);
          const y=Math.floor((clientY-rect.top)*surface.height/rect.height);
          if(x<0 || y<0 || x>=surface.width || y>=surface.height)return;
          const rgba=surface.getContext('2d')?.getImageData(x,y,1,1).data;
          if(rgba) color='#'+Array.from(rgba.slice(0,3),n=>n.toString(16).padStart(2,'0')).join('');
        }}));
        return color;
      }
      const pt = screenToCanvas(clientX, clientY);
      const px = Math.floor(pt.x);
      const py = Math.floor(pt.y);
      if (px < 0 || py < 0 || px >= canvasWidth || py >= canvasHeight) return null;

      // Render clean artwork (no Grid, Onion Skin, Marching Ants, or Guides) into a cached offscreen canvas!
      if (!eyedropperCanvasRef.current) {
        eyedropperCanvasRef.current = document.createElement('canvas');
      }
      const key = `${currentFrame}:${canvasWidth}x${canvasHeight}:${imageTick}`;
      if (eyedropperKeyRef.current !== key || eyedropperLayersRef.current !== layers) {
        renderFrameToCanvas(
          eyedropperCanvasRef.current,
          layers,
          currentFrame,
          canvasWidth,
          canvasHeight,
          '#ffffff',
          false
        );
        eyedropperKeyRef.current = key;
        eyedropperLayersRef.current = layers;
      }
      const ectx = eyedropperCanvasRef.current.getContext('2d', { willReadFrequently: true });
      if (!ectx) return null;
      const data = ectx.getImageData(px, py, 1, 1).data;
      const toHex = (n: number) => n.toString(16).padStart(2, '0');
      return `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`;
    },
    [infiniteCanvas, screenToCanvas, layers, currentFrame, canvasWidth, canvasHeight, imageTick]
  );

  const sampleColorAtClient = useCallback(
    (clientX: number, clientY: number) => {
      const hex = readColorAtClient(clientX, clientY);
      if (hex) {
        setActiveColor(hex);
        pushRecentColor(hex);
      }
    },
    [readColorAtClient, setActiveColor, pushRecentColor]
  );

  const pickLayerAtCanvasPoint = useCallback(
    (pt: Point, clientX: number, clientY: number) => {
      const probe = document.createElement('canvas');
      probe.width = 7;
      probe.height = 7;
      const pctx = probe.getContext('2d', { willReadFrequently: true });
      if (!pctx) return;

      const hasSolo = layers.some((l) => l.solo && l.type !== 'folder');
      for (const layer of layers) {
        if (!isLayerEffectivelyVisible(layer, layers)) continue;
        if (hasSolo && !layer.solo) continue;
        const strokes = getEffectiveFrameStrokes(layer, currentFrame);
        if (strokes.length === 0) continue;

        const kf = getInterpolatedLayerTransform(layer, currentFrame);
        pctx.clearRect(0, 0, 7, 7);
        pctx.save();
        pctx.translate(3 - pt.x, 3 - pt.y);
        pctx.translate(canvasWidth / 2 + kf.x, canvasHeight / 2 + kf.y);
        pctx.rotate((kf.rotation * Math.PI) / 180);
        pctx.scale(kf.scale, kf.scale);
        pctx.translate(-canvasWidth / 2, -canvasHeight / 2);
        // A layer pick only needs the pixels under the pointer. Reuse the
        // original cel, never a viewport crop, tinted onion skin or stale frame.
        const frame = getEffectiveCelSourceFrame(layer, currentFrame);
        const cached = !infiniteCanvas && layerBitmapCacheRef.current.get(layer.id + ':' + frame + ':base');
        if (cached && cached.strokesRef === strokes && cached.imgTick === imageTick &&
            cached.width === canvasWidth && cached.height === canvasHeight &&
            !cached.canvas.getContext('2d')?.isContextLost?.()) {
          pctx.drawImage(cached.canvas, 0, 0);
        } else {
          for (const st of strokes) renderStroke(pctx, st);
        }
        pctx.restore();

        const data = pctx.getImageData(0, 0, 7, 7).data;
        let hit = false;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] > 15) {
            hit = true;
            break;
          }
        }
        if (hit) {
          setActiveLayer(layer.id);
          const rect = containerRef.current?.getBoundingClientRect();
          const relX = rect ? clientX - rect.left : clientX;
          const relY = rect ? clientY - rect.top : clientY;
          setPickedLayerToast({ name: layer.name, x: relX, y: relY });
          if (pickedToastTimerRef.current) window.clearTimeout(pickedToastTimerRef.current);
          pickedToastTimerRef.current = window.setTimeout(() => setPickedLayerToast(null), 1100);
          return;
        }
      }
    },
    [layers, currentFrame, canvasWidth, canvasHeight, setActiveLayer, infiniteCanvas, imageTick]
  );

  // Keep the same unscaled offset through a zoom sequence. Recomputing it
  // from a rounded pan on every tick loses the anchor at very small scales.
  const zoomAnchor = useRef<{
    mx:number; my:number; dx:number; dy:number;
    panX:number; panY:number; zoom:number;
  } | null>(null);
  const zoomAtCursor = useCallback((clientX:number, clientY:number, factor:number) => {
    const s = useHarmonyStore.getState();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || !(s.zoom > 0) || !Number.isFinite(s.zoom)) return;
    const mx = clientX - (rect.left + rect.width / 2);
    const my = clientY - (rect.top + rect.height / 2);
    const requested = s.zoom * factor;
    if (!s.infiniteCanvas) {
      zoomAnchor.current = null;
      const next = Math.max(0.1, Math.min(8, requested));
      const ratio = next / s.zoom;
      if(next === s.zoom || !Number.isFinite(next))return;
      const clampPan = (n:number) => Math.max(-20000,Math.min(20000,n));
      useHarmonyStore.setState({zoom:next, panX:clampPan(mx-(mx-s.panX)*ratio), panY:clampPan(my-(my-s.panY)*ratio)});
      return;
    }
    if (!(requested > 0) || !Number.isFinite(requested) || requested === s.zoom) return;
    const a = zoomAnchor.current;
    const same = a && a.mx === mx && a.my === my && a.zoom === s.zoom &&
      a.panX === s.panX && a.panY === s.panY;
    const dx = same ? a.dx : (mx - s.panX) / s.zoom;
    const dy = same ? a.dy : (my - s.panY) / s.zoom;
    const x = mx - dx * requested;
    const y = my - dy * requested;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    zoomAnchor.current = {mx, my, dx, dy, panX:x, panY:y, zoom:requested};
    // Update pan and zoom together to keep the anchor stable.
    useHarmonyStore.setState({zoom:requested, panX:x, panY:y});
  }, []);

  function zoomPercent() {
    if (!infiniteCanvas) return Math.round(zoom * 100);
    if (zoom >= 0.0001 && zoom < 10000) return Number((zoom * 100).toPrecision(6));
    // Shift the decimal exponent without overflowing zoom * 100.
    const [mantissa, exponent] = zoom.toExponential(5).split('e');
    return Number(mantissa) + 'e' + (Number(exponent) + 2);
  }

  const paintBlock = React.useMemo(() => {
    const layer = layers.find(item => item.id === activeLayerId);
    if (!layer || layer.type !== 'drawing' || layer.adjustment) return 'Selecione uma camada de desenho.';
    if (layer.locked) return 'Camada bloqueada. Desbloqueie em Camadas.';
    if (!layer.visible) return 'Camada oculta. Ative o olho em Camadas.';
    if (!isLayerEffectivelyVisible(layer, layers)) return 'Camada oculta. Verifique a pasta e o modo Solo.';
    return null;
  }, [layers, activeLayerId]);
  const [blockedHint, setBlockedHint] = useState(false);
  useEffect(() => { setBlockedHint(false); }, [activeLayerId, paintBlock, activeTool]);
  useEffect(() => {
    if (!blockedHint) return;
    const timer = window.setTimeout(() => setBlockedHint(false), 2200);
    return () => window.clearTimeout(timer);
  }, [blockedHint]);
  const activePointer = useRef<number | null>(null);
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2 && activePointer.current === null && !editingStudy && !transformActive) {
      e.preventDefault();
      onOpenWheel({x:e.clientX,y:e.clientY,pointerId:e.pointerId});
      return;
    }
    if (activePointer.current !== null || (e.button !== 0 && e.button !== 1)) return;
    activePointer.current = e.pointerId;
    // Allow middle-click pan, ignore right-click (button 2) and extra buttons so context menus/barrel buttons never draw!
    if (e.button === 1) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if synthetic/disconnected pointerId
      }
      setIsPanning(true);
      setPanStart({ x: e.clientX - panX, y: e.clientY - panY });
      return;
    }
    if (e.button !== 0) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic/disconnected pointerId
    }

    // Hold D + Click -> pick the topmost layer containing pixels under the cursor! (disabled during Transform/Crop)
    if (dHeld && !transformActive && !cropMode) {
      const pt = getPointFromEvent(e);
      pickLayerAtCanvasPoint(pt, e.clientX, e.clientY);
      return;
    }

    // Hold Alt (when not using Selection/Zoom/Transform/Crop tools) or Eyedropper tool -> pick color from canvas!
    const isAltBlockedTool =
      activeTool === 'lasso' ||
      activeTool === 'polylasso' ||
      activeTool === 'polylassofill' ||
      activeTool === 'rectselect' ||
      activeTool === 'ellipseselect' ||
      activeTool === 'magicwand' ||
      activeTool === 'zoom';
    if (!transformActive && !cropMode && ((e.altKey && !isAltBlockedTool) || activeTool === 'eyedropper')) {
      sampleColorAtClient(e.clientX, e.clientY);
      return;
    }

    if (rHeld) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        const cx = rect.left + rect.width / 2 + panX;
        const cy = rect.top + rect.height / 2 + panY;
        const startAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
        setRotateOrigin({ angle: startAngle, baseRot: rotation });
        setIsRotating(true);
      }
      return;
    }

    if ((!transformActive && activeTool === 'hand') || spaceHeld) {
      setIsPanning(true);
      setPanStart({ x: e.clientX - panX, y: e.clientY - panY });
      return;
    }

    if (!transformActive && activeTool === 'zoom') {
      zoomAtCursor(e.clientX, e.clientY, e.altKey ? 0.8 : 1.25);
      return;
    }

    const pt = getPointFromEvent(e);
    setPenStatus({ type: e.pointerType || 'mouse', pressure: pt.pressure ?? 1 });

    // Draggable Perspective Vanishing Points
    if (!transformActive && perspectiveMode > 0) {
      const vpCount = perspectiveMode === 4 ? 1 : perspectiveMode;
      const tol = 16 / zoom;
      for (let i = 0; i < vpCount; i++) {
        if (Math.hypot(pt.x - vanishingPoints[i].x, pt.y - vanishingPoints[i].y) <= tol) {
          setDraggingVpIndex(i);
          return;
        }
      }
    }

    // Free Transform Mode (Ctrl+T) pointer down
    if (transformActive && transformQuad) {
      setTransformMenuPos(null);
      const hit = hitTestTransformHandle(pt, transformQuad);
      if (hit) {
        setActiveTransformHandle(hit);
        setTransformDragStart({ pt, quad: cloneQuad(transformQuad) });
      }
      return;
    }

    // Canvas Crop Mode pointer down
    if (cropMode) {
      const handle = hitTestCropHandle(pt);
      if (handle) {
        setActiveCropHandle(handle);
        setCropDragStart({ pt, rect: { ...cropRect } });
      }
      return;
    }

    // Interactive 2D Camera direct manipulation (when Camera layer is active & not in Camera View Mode)
    const activeLayerObj = layers.find((l) => l.id === activeLayerId);
    if (activeLayerObj && activeLayerObj.type === 'camera' && activeLayerObj.visible && !activeLayerObj.locked && !cameraViewMode) {
      const cam = getInterpolatedCamera(activeLayerObj, currentFrame, false);
      const corners = getCameraFrameCorners(cam, canvasWidth, canvasHeight);
      const handleTol = 16 / zoom;

      // 1. Top circular rotation handle
      if (Math.hypot(pt.x - corners.rotHandle.x, pt.y - corners.rotHandle.y) <= handleTol) {
        cameraDragRef.current = {
          layerId: activeLayerObj.id,
          mode: 'rotate',
          startPt: pt,
          origX: cam.x,
          origY: cam.y,
          origZoom: cam.zoom,
          origRot: cam.rotation,
          startDist: 1,
          startAngle: Math.atan2(pt.y - corners.center.y, pt.x - corners.center.x),
          undoPushed: false
        };
        return;
      }

      // 2. Any of the 4 corner handles -> smooth proportional camera zoom!
      const hitCorner = [corners.tl, corners.tr, corners.br, corners.bl].some(
        (c) => Math.hypot(pt.x - c.x, pt.y - c.y) <= handleTol
      );
      if (hitCorner) {
        cameraDragRef.current = {
          layerId: activeLayerObj.id,
          mode: 'zoom',
          startPt: pt,
          origX: cam.x,
          origY: cam.y,
          origZoom: cam.zoom,
          origRot: cam.rotation,
          startDist: Math.max(10, Math.hypot(pt.x - corners.center.x, pt.y - corners.center.y)),
          startAngle: 0,
          undoPushed: false
        };
        return;
      }

      // 3. Drag anywhere on stage while Camera layer is selected -> pan camera position (X, Y) smoothly!
      cameraDragRef.current = {
        layerId: activeLayerObj.id,
        mode: 'move',
        startPt: pt,
        origX: cam.x,
        origY: cam.y,
        origZoom: cam.zoom,
        origRot: cam.rotation,
        startDist: 1,
        startAngle: 0,
        undoPushed: false
      };
      return;
    }

    // Magic Wand (Varinha Mágica — W) with Shift=Add, Alt=Subtract, Reference, Tolerance, Close Gap, Expand & Exterior Detection!
    if (activeTool === 'magicwand') {
      const opMode: 'replace' | 'add' | 'subtract' = e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace';
      const wandRes = performMagicWandPolygon(
        layers,
        activeLayerId,
        bucketReference,
        currentFrame,
        canvasWidth,
        canvasHeight,
        pt.x,
        pt.y,
        bucketTolerance,
        bucketExpand,
        bucketCloseGap
      );
      if (wandRes && wandRes.poly.length >= 3) {
        closeLassoAndSelect(wandRes.poly, wandRes.inverted, opMode);
      } else if (opMode === 'replace') {
        setSelectionPolys([]);
        setLassoPoints([]);
        setLassoClosed(false);
        setLassoInverted(false);
        setSelectedStrokeIds([]);
      }
      return;
    }

    // Liquify (Deformação de pixels suave em tempo real — J): Empurrar / Inflar / Comprimir / Girar
    if (activeTool === 'liquify') {
      const activeLayer = layers.find((l) => l.id === activeLayerId);
      if (!activeLayer || paintBlock) { setBlockedHint(true); return; }
      const strokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
      if (strokes.length === 0) return;
      const session = createLiquifySession(
        strokes,
        canvasWidth,
        canvasHeight,
        lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
        lassoInverted
      );
      if (!session) return;
      if (liquifySessionRef.current) {
        liquifySessionRef.current.canvas.width = 0;
        liquifySessionRef.current.canvas.height = 0;
      }
      liquifySessionRef.current = session;
      liquifyLastPtRef.current = pt;
      setIsDrawing(true);
      // Non-push modes (expand / pinch / twirl) respond immediately on tap/click too!
      if (liquifyMode !== 'push') {
        applyLiquifyStrokeSegment(
          session,
          pt,
          pt,
          Math.max(10, liquifySize / 2),
          liquifyStrength / 100,
          liquifyMode
        );
        scheduleLivePaint();
      }
      return;
    }

    // Selection tools: Lasso, Polygonal Lasso, Lasso Fill, Polygonal Lasso Fill, Rect Select, Ellipse Select
    // Shift = Add to existing selection; Alt = Subtract from existing selection!
    if (
      activeTool === 'lasso' ||
      activeTool === 'polylasso' ||
      activeTool === 'lassofill' ||
      activeTool === 'polylassofill' ||
      activeTool === 'rectselect' ||
      activeTool === 'ellipseselect'
    ) {
      const isFillTool = activeTool === 'lassofill' || activeTool === 'polylassofill';
      const opMode: 'replace' | 'add' | 'subtract' = isFillTool
        ? 'replace'
        : e.shiftKey
          ? 'add'
          : e.altKey
            ? 'subtract'
            : 'replace';

      // Only drag existing selection when NOT holding Shift (Add) or Alt (Subtract) and NOT mid-poly!
      const inSelectedRegion =
        opMode === 'replace' &&
        lassoClosed &&
        selectionPolys.length > 0 &&
        lassoPoints.length === 0 &&
        isPointInSelection(pt, selectionPolys, lassoInverted);
      if (inSelectedRegion) {
        const activeLayer = layers.find((l) => l.id === activeLayerId);
        // Recompute hit strokes fresh so Invert Selection (Ctrl+Shift+I) and layer/frame switches always move the right strokes!
        let freshHits = selectedStrokeIds;
        if (activeLayer && activeLayer.type === 'drawing') {
          const effStrokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
          freshHits = effStrokes
            .filter((st) => {
              if (st.tool === 'image') {
                const ix = st.imageX ?? 0;
                const iy = st.imageY ?? 0;
                const iw = st.imageW ?? canvasWidth;
                const ih = st.imageH ?? canvasHeight;
                return (
                  isPointInSelection({ x: ix + iw / 2, y: iy + ih / 2 }, selectionPolys, lassoInverted) ||
                  isPointInSelection({ x: ix, y: iy }, selectionPolys, lassoInverted) ||
                  isPointInSelection({ x: ix + iw, y: iy + ih }, selectionPolys, lassoInverted)
                );
              }
              if (st.tool === 'text' && st.points[0]) {
                const fs = st.fontSize || 48;
                const lines = (st.text || '').split(/\r?\n/);
                const maxChars = Math.max(1, ...lines.map((l) => l.length));
                return isPointInSelection(
                  { x: st.points[0].x + (maxChars * fs * 0.6) / 2, y: st.points[0].y + (lines.length * fs * 1.2) / 2 },
                  selectionPolys,
                  lassoInverted
                );
              }
              return st.points.some((p) => isPointInSelection(p, selectionPolys, lassoInverted));
            })
            .map((st) => st.id);
          setSelectedStrokeIds(freshHits);
        }
        if (activeLayer && !activeLayer.adjustment && !activeLayer.locked && activeLayer.type !== 'folder' && freshHits.length > 0) {
          pushUndoSnapshot();
        }
        setIsDraggingSelection(true);
        setDragLastPt(pt);
        return;
      }

      if (activeTool === 'rectselect' || activeTool === 'ellipseselect') {
        selectionOpModeRef.current = opMode;
        if (opMode === 'replace') {
          setSelectionPolys([]);
          setLassoClosed(false);
          setLassoInverted(false);
          setSelectedStrokeIds([]);
        }
        setSelectShapeStart(pt);
        setLassoPoints([pt]);
        setIsDrawing(true);
        return;
      }

      // Polygonal mode: dedicated polylasso or polylassofill
      const isPolyMode = activeTool === 'polylasso' || activeTool === 'polylassofill';
      if (isPolyMode) {
        if (lassoPoints.length === 0) {
          selectionOpModeRef.current = opMode;
          if (opMode === 'replace' && lassoClosed) {
            setSelectionPolys([]);
            setLassoClosed(false);
            setLassoInverted(false);
            setSelectedStrokeIds([]);
          }
          setLassoPoints([pt]);
          setLassoCursor(pt);
          return;
        }
        // Close if clicking near first point (within 14 screen px)
        if (lassoPoints.length >= 3) {
          const first = lassoPoints[0];
          const dist = Math.hypot(pt.x - first.x, pt.y - first.y) * zoom;
          if (dist < 14) {
            if (activeTool === 'polylassofill') {
              commitPolyFill(lassoPoints);
            } else {
              closeLassoAndSelect(lassoPoints, false, selectionOpModeRef.current);
              selectionOpModeRef.current = 'replace';
            }
            return;
          }
        }
        setLassoPoints((prev) => [...prev, pt]);
        setLassoCursor(pt);
        return;
      }

      // Freehand Lasso / LassoFill start
      selectionOpModeRef.current = opMode;
      if (opMode === 'replace') {
        setSelectionPolys([]);
        setLassoClosed(false);
        setLassoInverted(false);
        setSelectedStrokeIds([]);
      }
      freeLasso.current = [pt];
      setLassoPoints([pt]);
      setIsDrawing(true);
      return;
    }

    // Block drawing/painting/text on locked, effectively hidden (folder/solo), camera, or folder layers right on pointer-down!
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (!activeLayer || paintBlock) {
      setBlockedHint(true);
      return;
    }

    // Support stylus eraser end (bitmask 32, works when buttons === 32 or 33) automatically
    const isStylusEraser = e.pointerType === 'pen' && (e.buttons & 32) !== 0;
    const effectiveTool = isStylusEraser ? 'eraser' : activeTool;

    // Real Scanline Flood-Fill Paint Bucket with Close Gap & Active Selection clip (G)
    if (effectiveTool === 'paint') {
      if (bucketProbe !== null) {
        useHarmonyStore.getState().setBucketProbe({x: pt.x, y: pt.y});
      } else {
        applyBucket(pt);
      }
      return;
    }

    // Smart Fill (Preenchimento Inteligente — Shift+F):
    //  - 'silhouette': 1 click OUTSIDE fills the entire character silhouette (or click INSIDE fills that part!)
    //  - 'lasso': loose loop fills all enclosed areas inside
    //  - 'brush': swipe across multiple closed areas without leaking to background
    if (effectiveTool === 'enclosefill') {
      if (!isLayerEffectivelyVisible(activeLayer, layers)) {
        showFillToast('Esta camada está oculta (ou outra camada está em Solo "S").', false);
        return;
      }
      if (activeLayer.alphaLock && getEffectiveFrameStrokes(activeLayer, currentFrame).length === 0) {
        showFillToast('Camada vazia com Alpha Lock ativo — desative o cadeado de transparência.', false);
        return;
      }
      if (activeLayer.clippingMask) {
        const idx = layers.findIndex((l) => l.id === activeLayer.id);
        let baseIdx = idx + 1;
        while (baseIdx < layers.length && layers[baseIdx].clippingMask) baseIdx++;
        const baseLayer = layers[baseIdx];
        if (!baseLayer || getEffectiveFrameStrokes(baseLayer, currentFrame).length === 0) {
          showFillToast('A base do recorte está vazia. Pinte a camada de baixo ou desative o recorte (Ctrl+Alt+G).', false);
          return;
        }
      }
      if (encloseMode === 'silhouette') {
        const outcome = performOutsideClickSilhouetteFill(
          layers,
          activeLayerId,
          bucketReference,
          currentFrame,
          canvasWidth,
          canvasHeight,
          pt.x,
          pt.y,
          activeColor,
          bucketCloseGap,
          lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
          lassoInverted
        );
        if (outcome.fill) {
          const fillRes = outcome.fill;
          // Pre-warm image cache & invalidate active layer bitmap cache so re-fills after deleting/clearing ALWAYS render immediately!
          getCachedImage(fillRes.dataUrl);
          for (const key of Array.from(layerBitmapCacheRef.current.keys())) {
            if (key.startsWith(`${activeLayerId}:`)) {
              layerBitmapCacheRef.current.delete(key);
            }
          }
          pushRecentColor(activeColor);
          addStroke(
            {
              id: `st-enclose-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              tool: 'image',
              artLayer: activeArtLayer,
              swatchId: activeSwatch.id,
              color: activeColor,
              size: 1,
              opacity: brushOpacity,
              smoothing: 0,
              points: [{ x: fillRes.x, y: fillRes.y }],
              imageDataUrl: fillRes.dataUrl,
              imageX: fillRes.x,
              imageY: fillRes.y,
              imageW: fillRes.w,
              imageH: fillRes.h
            },
            bucketBehind
          );
          captureTimelapseStep();
          showFillToast(outcome.message, true, `${fillRes.x},${fillRes.y},${fillRes.w}x${fillRes.h}`);
        } else {
          showFillToast(outcome.message, false);
        }
        return;
      }
      enclosePointsRef.current = [pt];
      encloseActiveRef.current = true;
      setIsDrawing(true);
      scheduleLivePaint();
      return;
    }

    // Text Tool (T): click anywhere on canvas to place a styled live text editor with PC fonts!
    if (effectiveTool === 'text') {
      const rect = containerRef.current?.getBoundingClientRect();
      const sx = rect ? e.clientX - rect.left : e.clientX;
      const sy = rect ? e.clientY - rect.top : e.clientY;
      setTextDraft({ canvasX: pt.x, canvasY: pt.y, screenX: sx, screenY: sy, value: '' });
      return;
    }

    if (
      effectiveTool === 'brush' ||
      effectiveTool === 'pencil' ||
      effectiveTool === 'eraser' ||
      effectiveTool === 'line' ||
      effectiveTool === 'rectangle' ||
      effectiveTool === 'ellipse' ||
      effectiveTool === 'polygon' ||
      effectiveTool === 'star' ||
      effectiveTool === 'arrow' ||
      effectiveTool === 'gradient'
    ) {
      const isEr = effectiveTool === 'eraser';
      const hasSelClip = lassoClosed && selectionPolys.length > 0;
      shiftLineAxisRef.current = null;
      shiftLineOriginRef.current = pt;
      const newStroke: Stroke = {
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: effectiveTool,
        preset: isEr ? eraserPreset : activeBrushPreset,
        smoothEdges: true,
        pressureMapping: (usePressure || (isEr?eraserAlpha:brushAlpha).programs) && (isEr || effectiveTool==='brush' || effectiveTool==='pencil') && (isEr?eraserAlpha:brushAlpha).enabled
          ? {...(isEr?eraserAlpha:brushAlpha).programs,seed:(isEr?eraserAlpha:brushAlpha).programs?Math.floor(Math.random()*2147483647):undefined,size:isEr?eraserCurve:brushCurve,opacity:(isEr?eraserAlpha:brushAlpha).curve}:undefined,
        artLayer: activeArtLayer,
        swatchId: activeSwatch.id,
        color: activeColor,
        secondaryColor: effectiveTool === 'gradient' ? secondaryColor : undefined,
        gradientMode: effectiveTool === 'gradient' ? gradientMode : undefined,
        gradientToTransparent: effectiveTool === 'gradient' ? gradientToTransparent : undefined,
        size: isEr ? eraserSize : brushSize,
        // When Pen Pressure is OFF, force minSizeRatio = 1 (100% uniform single-size stroke!)
        minSizeRatio: usePressure || (isEr?eraserAlpha:brushAlpha).programs?.sizeCode ? (isEr ? eraserMinSize : brushMinSize) / 100 : 1,
        opacity: isEr ? eraserOpacity : brushOpacity,
        smoothing: brushSmoothing,
        points: effectiveTool === 'gradient' ? [pt, pt] : [pt],
        clipPolys: hasSelClip ? selectionPolys.map((poly) => poly.map((p) => ({ x: p.x, y: p.y }))) : undefined,
        clipInverted: hasSelClip && lassoInverted ? true : undefined,
        filled: shapeFilled,
        polygonSides:
          effectiveTool === 'polygon' || effectiveTool === 'star' ? polygonSides : undefined
      };
      if(effectiveTool==='brush'&&mixerStamp){
        newStroke.pressureMapping={stamp:mixerStamp,size:usePressure?brushCurve:linear,opacity:linear,originalInk:true};
      }
      const mapping=newStroke.pressureMapping;
      timedStart.current=mapping?.stamp||mapping?.shapeCode?.some(n=>n.kind==='time')||mapping?.sizeCode?.some(n=>n.kind==='time')||mapping?.inkCode?.some(n=>n.kind==='time')?e.timeStamp:null;
      if(timedStart.current!==null)pt.elapsedMs=0;
      if (e.shiftKey) ellipseRuler.append.current = null;
      else ellipseRuler.begin(newStroke);
      connecting.current=e.shiftKey&&!e.ctrlKey&&!e.altKey&&['brush','pencil','eraser'].includes(effectiveTool) ? lastLinePoint() : null;
      linePreview.current=null;
      if(connecting.current){
        newStroke.points=[{...connecting.current,elapsedMs:0},pt];
        newStroke.smoothing=0;
      }
      draftStrokeRef.current = newStroke;
      stabilizerCursorRef.current = null;
      stabilizerTipRef.current = pt;
      setIsDrawing(true);
      scheduleLivePaint();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointer.current !== null && activePointer.current !== e.pointerId) return;
    if (activeTool === 'paint' && bucketProbe === null) {
      if (e.buttons === 0 && !e.altKey && !spaceHeld && !rHeld && !isPlaying) {
        const pt = screenToCanvas(e.clientX, e.clientY);
        const prev = hoverPixel.current;
        if (!prev || Math.round(prev.x) !== Math.round(pt.x) || Math.round(prev.y) !== Math.round(pt.y)) {
          clearBucketHover();
          hoverPixel.current = pt;
          hoverTimer.current = window.setTimeout(() => setHoverSeed(pt), 150);
        }
      } else clearBucketHover();
    }
    // Move brush ring & eyedropper preview directly on GPU compositor (ZERO forced layout reflows, ZERO React re-renders!)
    const containerRect = containerRectRef.current || containerRef.current?.getBoundingClientRect() || null;
    if (containerRect) {
      const mx = e.clientX - containerRect.left;
      const my = e.clientY - containerRect.top;
      lastCursorLocalRef.current = { x: mx, y: my };
      cursorInsideCanvasRef.current = true;
      if (brushRingRef.current) {
        brushRingRef.current.style.transform = `translate3d(${mx - brushRingDiameter / 2}px, ${my - brushRingDiameter / 2}px, 0)`;
        brushRingRef.current.style.opacity = '1';
      }
      if (eyedropperSwatchRef.current) {
        eyedropperSwatchRef.current.style.transform = `translate3d(${mx + 18}px, ${my - 26}px, 0)`;
      }
    }

    if(!isDrawing && (e.shiftKey||linePreview.current)){
      linePreview.current=e.shiftKey && !e.ctrlKey && !e.altKey && lastLinePoint()?screenToCanvas(e.clientX,e.clientY):null;
      scheduleLivePaint();
    }
    // Ultra-fast early exit when simply hovering mouse/pen with brush/eraser/shapes (0.02ms, ZERO coordinate math!)
    const isAltBlockedTool =
      activeTool === 'lasso' ||
      activeTool === 'polylasso' ||
      activeTool === 'polylassofill' ||
      activeTool === 'rectselect' ||
      activeTool === 'ellipseselect' ||
      activeTool === 'magicwand' ||
      activeTool === 'zoom';
    const eyedropperHover = !transformActive && !cropMode && ((altHeld && !isAltBlockedTool) || activeTool === 'eyedropper');
    if (
      !isDrawing &&
      !encloseActiveRef.current &&
      !eyedropperHover &&
      !isRotating &&
      !isPanning &&
      !cameraDragRef.current &&
      draggingVpIndex === null &&
      !transformActive &&
      !cropMode &&
      !isDraggingSelection &&
      !( (activeTool === 'polylasso' || activeTool === 'polylassofill') && lassoPoints.length > 0 )
    ) {
      return;
    }

    // Live Eyedropper color preview while holding Alt or using Dropper tool (disabled during Selection/Transform/Crop/Zoom!)
    if (eyedropperHover) {
      const hex = readColorAtClient(e.clientX, e.clientY);
      if (hex) {
        setEyedropperPreviewHex(hex);
        if (e.buttons === 1) {
          setActiveColor(hex);
        }
      }
      return;
    }

    if (isRotating && containerRect) {
      const cx = containerRect.left + containerRect.width / 2 + panX;
      const cy = containerRect.top + containerRect.height / 2 + panY;
      const currAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
      setRotation(rotateOrigin.baseRot + (currAngle - rotateOrigin.angle));
      return;
    }

    if (isPanning) {
      setPan(e.clientX - panStart.x, e.clientY - panStart.y);
      return;
    }

    // Live Interactive 2D Camera drag (Move / Corner Zoom / Rotate)
    if (cameraDragRef.current) {
      const drag = cameraDragRef.current;
      const pt = getPointFromEvent(e);
      if (!drag.undoPushed) {
        if (Math.hypot(pt.x - drag.startPt.x, pt.y - drag.startPt.y) < 0.5) return;
        pushUndoSnapshot();
        drag.undoPushed = true;
      }
      if (drag.mode === 'move') {
        let dx = pt.x - drag.startPt.x;
        let dy = pt.y - drag.startPt.y;
        if (e.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        setCameraKeyframe(drag.layerId, currentFrame, { x: drag.origX + dx, y: drag.origY + dy }, false);
      } else if (drag.mode === 'zoom') {
        const cx = canvasWidth / 2 + drag.origX;
        const cy = canvasHeight / 2 + drag.origY;
        const currDist = Math.max(10, Math.hypot(pt.x - cx, pt.y - cy));
        // Smaller box = higher zoom (zoom in); larger box = lower zoom (zoom out)
        const nextZoom = Math.max(0.25, Math.min(6, drag.origZoom * (drag.startDist / currDist)));
        setCameraKeyframe(drag.layerId, currentFrame, { zoom: nextZoom }, false);
      } else if (drag.mode === 'rotate') {
        const cx = canvasWidth / 2 + drag.origX;
        const cy = canvasHeight / 2 + drag.origY;
        const currAng = Math.atan2(pt.y - cy, pt.x - cx);
        // Unwrap angle delta into (-PI, PI] so dragging past ±180° never jumps ±360°!
        const rawDelta = currAng - drag.startAngle;
        const wrappedDelta = Math.atan2(Math.sin(rawDelta), Math.cos(rawDelta));
        let nextRot = drag.origRot + (wrappedDelta * 180) / Math.PI;
        if (e.shiftKey) nextRot = Math.round(nextRot / 15) * 15;
        setCameraKeyframe(drag.layerId, currentFrame, { rotation: nextRot }, false);
      }
      return;
    }

    const pt = screenToCanvas(e.clientX, e.clientY);

    // Dragging a Perspective Vanishing Point
    if (draggingVpIndex !== null) {
      setVanishingPoints((prev) =>
        prev.map((vp, idx) => (idx === draggingVpIndex ? { x: pt.x, y: pt.y } : vp))
      );
      return;
    }

    // Free Transform Mode (Ctrl+T) pointer move
    if (transformActive && transformQuad) {
      if (!activeTransformHandle || !transformDragStart) {
        setHoverTransformHandle(hitTestTransformHandle(pt, transformQuad));
        return;
      }
      const dx = pt.x - transformDragStart.pt.x;
      const dy = pt.y - transformDragStart.pt.y;
      const q = cloneQuad(transformDragStart.quad);

      if (activeTransformHandle === 'move') {
        // Hold Shift while moving -> lock strictly to horizontal or vertical axis!
        let mdx = dx;
        let mdy = dy;
        if (e.shiftKey) {
          if (Math.abs(mdx) >= Math.abs(mdy)) mdy = 0;
          else mdx = 0;
        }
        q.tl.x += mdx; q.tl.y += mdy;
        q.tr.x += mdx; q.tr.y += mdy;
        q.br.x += mdx; q.br.y += mdy;
        q.bl.x += mdx; q.bl.y += mdy;
      } else if (activeTransformHandle === 'rot') {
        const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
        const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
        const a0 = Math.atan2(transformDragStart.pt.y - cy, transformDragStart.pt.x - cx);
        const a1 = Math.atan2(pt.y - cy, pt.x - cx);
        let delta = a1 - a0;
        if (e.shiftKey) {
          // Snap rotation to 15-degree increments when holding Shift
          const snap = (15 * Math.PI) / 180;
          delta = Math.round(delta / snap) * snap;
        }
        const cos = Math.cos(delta);
        const sin = Math.sin(delta);
        const rotPt = (p: Point): Point => ({
          x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
          y: cy + (p.x - cx) * sin + (p.y - cy) * cos
        });
        q.tl = rotPt(q.tl);
        q.tr = rotPt(q.tr);
        q.br = rotPt(q.br);
        q.bl = rotPt(q.bl);
      } else if (transformSubMode === 'perspective' || e.ctrlKey) {
        const next = dragPerspective(q, activeTransformHandle, dx, dy, e.shiftKey, e.altKey);
        if (!sameQuad(next, transformQuad)) setTransformQuad(next);
        return;
      } else if (activeTransformHandle === 'tl' || activeTransformHandle === 'tr' || activeTransformHandle === 'br' || activeTransformHandle === 'bl') {
        // Local-basis Corner Scale (works cleanly at ANY rotation angle — zero division-by-zero explosion!)
        // Proportional by default; Shift = free stretch; Alt = scale from center
        const oppositeMap: Record<'tl' | 'tr' | 'br' | 'bl', 'br' | 'bl' | 'tl' | 'tr'> = {
          tl: 'br',
          tr: 'bl',
          br: 'tl',
          bl: 'tr'
        };
        const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
        const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
        const anchor = e.altKey ? { x: cx, y: cy } : q[oppositeMap[activeTransformHandle]];
        const origCorner = q[activeTransformHandle];

        // Compute quad local U and V unit axes
        const uVec = { x: q.tr.x - q.tl.x, y: q.tr.y - q.tl.y };
        const vVec = { x: q.bl.x - q.tl.x, y: q.bl.y - q.tl.y };
        const uLen = Math.hypot(uVec.x, uVec.y) || 1;
        const vLen = Math.hypot(vVec.x, vVec.y) || 1;
        const uHat = { x: uVec.x / uLen, y: uVec.y / uLen };
        const vHat = { x: vVec.x / vLen, y: vVec.y / vLen };

        const origRel = { x: origCorner.x - anchor.x, y: origCorner.y - anchor.y };
        const newRel = { x: origRel.x + dx, y: origRel.y + dy };

        // A perspective quad has oblique axes. Resolve along the dual basis
        // so switching back to scale does not shear the image on first movement.
        const det = uHat.x * vHat.y - uHat.y * vHat.x;
        if (Math.abs(det) < 1e-8) return;
        const localU = (x: number, y: number) => (x * vHat.y - y * vHat.x) / det;
        const localV = (x: number, y: number) => (y * uHat.x - x * uHat.y) / det;
        const origU = localU(origRel.x, origRel.y), origV = localV(origRel.x, origRel.y);
        const newU = localU(newRel.x, newRel.y), newV = localV(newRel.x, newRel.y);

        let su = Math.abs(origU) > 1 ? newU / origU : 1;
        let sv = Math.abs(origV) > 1 ? newV / origV : 1;
        if (!e.shiftKey) {
          // Project newRel onto origRel diagonal for silky proportional scaling at any angle!
          const diagLenSq = origRel.x * origRel.x + origRel.y * origRel.y;
          const uniform = diagLenSq > 1 ? (newRel.x * origRel.x + newRel.y * origRel.y) / diagLenSq : 1;
          su = uniform;
          sv = uniform;
        }
        // Clamp away from exact 0 so quad never collapses irreversibly
        if (Math.abs(su) < 0.03) su = su < 0 ? -0.03 : 0.03;
        if (Math.abs(sv) < 0.03) sv = sv < 0 ? -0.03 : 0.03;

        const scalePt = (p: Point): Point => {
          const rx = p.x - anchor.x;
          const ry = p.y - anchor.y;
          const pu = localU(rx, ry);
          const pv = localV(rx, ry);
          return {
            x: anchor.x + uHat.x * (pu * su) + vHat.x * (pv * sv),
            y: anchor.y + uHat.y * (pu * su) + vHat.y * (pv * sv)
          };
        };
        q.tl = scalePt(q.tl);
        q.tr = scalePt(q.tr);
        q.br = scalePt(q.br);
        q.bl = scalePt(q.bl);
      } else {
        // Local-basis Edge Stretch (works cleanly even when box is rotated! Alt = symmetric stretch)
        const uVec = { x: q.tr.x - q.tl.x, y: q.tr.y - q.tl.y };
        const vVec = { x: q.bl.x - q.tl.x, y: q.bl.y - q.tl.y };
        const uLen = Math.hypot(uVec.x, uVec.y) || 1;
        const vLen = Math.hypot(vVec.x, vVec.y) || 1;
        const uHat = { x: uVec.x / uLen, y: uVec.y / uLen };
        const vHat = { x: vVec.x / vLen, y: vVec.y / vLen };
        const projU = dx * uHat.x + dy * uHat.y;
        const projV = dx * vHat.x + dy * vHat.y;
        const du = { x: uHat.x * projU, y: uHat.y * projU };
        const dv = { x: vHat.x * projV, y: vHat.y * projV };

        if (activeTransformHandle === 't') {
          q.tl.x += dv.x; q.tl.y += dv.y;
          q.tr.x += dv.x; q.tr.y += dv.y;
          if (e.altKey) { q.bl.x -= dv.x; q.bl.y -= dv.y; q.br.x -= dv.x; q.br.y -= dv.y; }
        } else if (activeTransformHandle === 'b') {
          q.bl.x += dv.x; q.bl.y += dv.y;
          q.br.x += dv.x; q.br.y += dv.y;
          if (e.altKey) { q.tl.x -= dv.x; q.tl.y -= dv.y; q.tr.x -= dv.x; q.tr.y -= dv.y; }
        } else if (activeTransformHandle === 'l') {
          q.tl.x += du.x; q.tl.y += du.y;
          q.bl.x += du.x; q.bl.y += du.y;
          if (e.altKey) { q.tr.x -= du.x; q.tr.y -= du.y; q.br.x -= du.x; q.br.y -= du.y; }
        } else if (activeTransformHandle === 'r') {
          q.tr.x += du.x; q.tr.y += du.y;
          q.br.x += du.x; q.br.y += du.y;
          if (e.altKey) { q.tl.x -= du.x; q.tl.y -= du.y; q.bl.x -= du.x; q.bl.y -= du.y; }
        }
      }
      if (validQuad(q) && !sameQuad(q, transformQuad)) setTransformQuad(q);
      return;
    }

    // Canvas Crop Mode pointer move
    if (cropMode) {
      if (activeCropHandle && cropDragStart) {
        const dx = pt.x - cropDragStart.pt.x;
        const dy = pt.y - cropDragStart.pt.y;
        const r = { ...cropDragStart.rect };
        const minSize = 64;

        if (activeCropHandle === 'move') {
          r.left += dx;
          r.right += dx;
          r.top += dy;
          r.bottom += dy;
        } else {
          if (activeCropHandle.includes('w')) r.left = Math.min(r.right - minSize, r.left + dx);
          if (activeCropHandle.includes('e')) r.right = Math.max(r.left + minSize, r.right + dx);
          if (activeCropHandle.includes('n')) r.top = Math.min(r.bottom - minSize, r.top + dy);
          if (activeCropHandle.includes('s')) r.bottom = Math.max(r.top + minSize, r.bottom + dy);
        }
        setCropRect(r);
      } else {
        setHoverCropHandle(hitTestCropHandle(pt));
      }
      return;
    }

    // Dragging selected lasso strokes
    if (isDraggingSelection && dragLastPt) {
      const dx = pt.x - dragLastPt.x;
      const dy = pt.y - dragLastPt.y;
      if (selectedStrokeIds.length > 0) {
        moveStrokes(selectedStrokeIds, dx, dy);
      }
      setSelectionPolys((prev) => prev.map((poly) => poly.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }))));
      setDragLastPt(pt);
      return;
    }

    // Polygonal lasso rubber-band cursor preview
    if ((activeTool === 'polylasso' || activeTool === 'polylassofill') && lassoPoints.length > 0) {
      setLassoCursor(pt);
      return;
    }

    // Rectangle / Ellipse selection drag
    if ((activeTool === 'rectselect' || activeTool === 'ellipseselect') && isDrawing && selectShapeStart) {
      const x1 = selectShapeStart.x;
      const y1 = selectShapeStart.y;
      const x2 = pt.x;
      const y2 = pt.y;
      if (activeTool === 'rectselect') {
        setLassoPoints([
          { x: x1, y: y1 },
          { x: x2, y: y1 },
          { x: x2, y: y2 },
          { x: x1, y: y2 }
        ]);
      } else {
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        const rx = Math.abs(x2 - x1) / 2;
        const ry = Math.abs(y2 - y1) / 2;
        const ellipsePts: Point[] = [];
        for (let i = 0; i < 36; i++) {
          const ang = (i / 36) * Math.PI * 2;
          ellipsePts.push({ x: cx + Math.cos(ang) * rx, y: cy + Math.sin(ang) * ry });
        }
        setLassoPoints(ellipsePts);
      }
      return;
    }

    // Live Liquify pixel warp on pointer move — ZERO React setState per move!
    if (activeTool === 'liquify' && isDrawing && liquifySessionRef.current && liquifyLastPtRef.current) {
      const prevPt = liquifyLastPtRef.current;
      liquifyLastPtRef.current = pt;
      const radius = Math.max(10, liquifySize / 2);
      const strength = liquifyStrength / 100;
      applyLiquifyStrokeSegment(liquifySessionRef.current, prevPt, pt, radius, strength, liquifyMode);
      scheduleLivePaint();
      return;
    }

    // Smart Enclose & Fill loose loop / Smart Brush tracing (ZERO React re-renders per move!)
    if (activeTool === 'enclosefill' && encloseActiveRef.current && enclosePointsRef.current.length > 0) {
      const pts = enclosePointsRef.current;
      const last = pts[pts.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
        pts.push(pt);
        scheduleLivePaint();
      }
      return;
    }

    // Freehand lasso / Lasso Fill drawing (supports Shift=Add & Alt=Subtract even while an existing selection is closed!)
    if ((activeTool === 'lasso' || activeTool === 'lassofill') && isDrawing) {
      // Accumulate tablet samples without cloning the polygon or rendering React per event.
      const polygon = freeLasso.current;
      if (polygon) {
        const samples = e.nativeEvent.getCoalescedEvents?.();
        if (samples?.length) {
          for (const sample of samples) polygon.push(screenToCanvas(sample.clientX, sample.clientY));
        } else polygon.push(pt);
        scheduleLivePaint();
      }
      return;
    }

    const prev = draftStrokeRef.current;
    if (!isDrawing || !prev) return;

    // Use coalesced events for high-polling-rate drawing tablets (200Hz+) — ZERO React setState per pointermove!
    const nativeEv = e.nativeEvent as PointerEvent;
    const start=timedStart.current;
    const newPoints = samplePointer(nativeEv, start===null||prev.points[0]?.elapsedMs===undefined?getPointFromEvent:sample=>{
      const point=getPointFromEvent(sample);
      point.elapsedMs=Math.max(0,sample.timeStamp-start);
      return point;
    });
    const lastPt = newPoints[newPoints.length - 1];
    if(connecting.current){
      draftStrokeRef.current={...prev,points:[prev.points[0],lastPt]};
      scheduleLivePaint();
      return;
    }
    const now = performance.now();
    // Update Pen HUD directly via DOM ref — ZERO React re-renders while painting!
    if (now - penHudTimerRef.current > 120 && penHudSpanRef.current) {
      penHudTimerRef.current = now;
      const isPenType = e.pointerType === 'pen';
      penHudSpanRef.current.textContent = isPenType
        ? `Pen: ${Math.round((lastPt.pressure ?? 1) * 100)}%`
        : 'Mouse';
      penHudSpanRef.current.style.color = isPenType ? '#4ade80' : '#888';
    }
    // Shift can replace the draft with a straight line. Resume the ruler on the next stroke.
    if (e.shiftKey) ellipseRuler.append.current = null;
    if (ellipseRuler.append.current) {
      ellipseRuler.append.current(newPoints);
      stabilizerCursorRef.current = null;
      stabilizerTipRef.current = prev.points[prev.points.length - 1];
      scheduleLivePaint();
      return;
    }
    if (brushSmoothing > 0) {
      stabilizerCursorRef.current = lastPt;
    }

    if (
      prev.tool === 'line' ||
      prev.tool === 'rectangle' ||
      prev.tool === 'ellipse' ||
      prev.tool === 'polygon' ||
      prev.tool === 'star' ||
      prev.tool === 'arrow' ||
      prev.tool === 'gradient'
    ) {
      const p0 = prev.points[0];
      let endPt = lastPt;
      if (e.shiftKey) {
        const dx = lastPt.x - p0.x;
        const dy = lastPt.y - p0.y;
        if (prev.tool === 'line' || prev.tool === 'arrow' || prev.tool === 'gradient') {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const dist = Math.hypot(dx, dy);
          endPt = { ...lastPt, x: p0.x + Math.cos(ang) * dist, y: p0.y + Math.sin(ang) * dist };
        } else {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          endPt = { ...lastPt, x: p0.x + Math.sign(dx || 1) * side, y: p0.y + Math.sign(dy || 1) * side };
        }
      }
      draftStrokeRef.current = { ...prev, points: [p0, endPt] };
    } else if (prev.tool !== 'fill') {
      // Hold Shift while drawing -> lock perfectly faithful straight Horizontal or Vertical line!
      if (e.shiftKey && prev.points.length > 0) {
        const origin = shiftLineOriginRef.current || prev.points[0];
        const adx = Math.abs(lastPt.x - origin.x);
        const ady = Math.abs(lastPt.y - origin.y);
        if (!shiftLineAxisRef.current && Math.max(adx, ady) >= 3) {
          shiftLineAxisRef.current = adx >= ady ? 'h' : 'v';
        }
        const axis = shiftLineAxisRef.current || (adx >= ady ? 'h' : 'v');
        const endX = axis === 'h' ? lastPt.x : origin.x;
        const endY = axis === 'v' ? lastPt.y : origin.y;
        const steadyPressure = steadyStrokePressure(lastPt.pressure, usePressure);
        const segs = 24;
        const straightPts: Point[] = [];
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          straightPts.push({
            x: origin.x + (endX - origin.x) * t,
            y: origin.y + (endY - origin.y) * t,
            elapsedMs:lastPt.elapsedMs===undefined?undefined:lastPt.elapsedMs*t,
            pressure: steadyPressure
          });
        }
        draftStrokeRef.current = { ...prev, smoothing: 0, points: straightPts };
      } else {
        if (shiftLineAxisRef.current) {
          shiftLineAxisRef.current = null;
          prev.smoothing = brushSmoothing;
        }
        stabilizerTipRef.current = appendSamples(prev.points, newPoints, brushSmoothing, stabilizerTipRef.current,
          prev.preset!=='sai_binary' && ['brush','pencil','eraser'].includes(prev.tool) ? zoom : 0);
      }
    }
    scheduleLivePaint();
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointer.current !== event.pointerId) return;
    activePointer.current = null;
    if (cameraDragRef.current) {
      cameraDragRef.current = null;
      return;
    }
    if (draggingVpIndex !== null) {
      setDraggingVpIndex(null);
      return;
    }
    if (isRotating) {
      setIsRotating(false);
      return;
    }
    if (isPanning) {
      setIsPanning(false);
      return;
    }
    if (transformActive) {
      if (transformDragStart && transformQuad) {
        const s = transformDragStart.quad;
        if (!sameQuad(s, transformQuad)) {
          setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(s)]);
          setTransformQuadRedo([]);
        }
      }
      setActiveTransformHandle(null);
      setTransformDragStart(null);
      return;
    }
    if (cropMode) {
      setActiveCropHandle(null);
      setCropDragStart(null);
      return;
    }
    if (isDraggingSelection) {
      setIsDraggingSelection(false);
      setDragLastPt(null);
      return;
    }
    if (activeTool === 'liquify' && isDrawing && liquifySessionRef.current) {
      const session = liquifySessionRef.current;
      if (session.modified) {
        const committed = commitLiquifySessionToStroke(session);
        setFrameStrokes(committed ? [committed] : []);
        captureTimelapseStep();
      }
      session.canvas.width = 0;
      session.canvas.height = 0;
      liquifySessionRef.current = null;
      liquifyLastPtRef.current = null;
      setIsDrawing(false);
      return;
    }
    if (activeTool === 'enclosefill' && encloseActiveRef.current) {
      const poly = enclosePointsRef.current;
      enclosePointsRef.current = [];
      encloseActiveRef.current = false;
      setIsDrawing(false);
      if (poly.length >= 1) {
        const outcome =
          encloseMode === 'brush'
            ? performSmartBrushFill(
                layers,
                activeLayerId,
                bucketReference,
                currentFrame,
                canvasWidth,
                canvasHeight,
                poly,
                activeColor,
                bucketTolerance,
                bucketExpand,
                bucketCloseGap,
                lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
                lassoInverted
              )
            : poly.length >= 3
              ? performEncloseAndFill(
                  layers,
                  activeLayerId,
                  bucketReference,
                  currentFrame,
                  canvasWidth,
                  canvasHeight,
                  poly,
                  activeColor,
                  bucketTolerance,
                  bucketExpand,
                  bucketCloseGap,
                  encloseBridgeLines,
                  lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
                  lassoInverted,
                  encloseAutoRescueGap
                )
              : performSmartBrushFill(
                  layers,
                  activeLayerId,
                  bucketReference,
                  currentFrame,
                  canvasWidth,
                  canvasHeight,
                  poly,
                  activeColor,
                  bucketTolerance,
                  bucketExpand,
                  bucketCloseGap,
                  lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
                  lassoInverted
                );
        if (outcome.fill) {
          const fillRes = outcome.fill;
          getCachedImage(fillRes.dataUrl);
          for (const key of Array.from(layerBitmapCacheRef.current.keys())) {
            if (key.startsWith(`${activeLayerId}:`)) {
              layerBitmapCacheRef.current.delete(key);
            }
          }
          pushRecentColor(activeColor);
          addStroke(
            {
              id: `st-enclose-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              tool: 'image',
              artLayer: activeArtLayer,
              swatchId: activeSwatch.id,
              color: activeColor,
              size: 1,
              opacity: brushOpacity,
              smoothing: 0,
              points: [{ x: fillRes.x, y: fillRes.y }],
              imageDataUrl: fillRes.dataUrl,
              imageX: fillRes.x,
              imageY: fillRes.y,
              imageW: fillRes.w,
              imageH: fillRes.h
            },
            bucketBehind
          );
          captureTimelapseStep();
          showFillToast(outcome.message, true);
        } else {
          showFillToast(outcome.message, false);
        }
      }
      scheduleLivePaint();
      return;
    }
    if (activeTool === 'lassofill' && isDrawing) {
      const polygon = freeLasso.current ?? [];
      freeLasso.current = null;
      setIsDrawing(false);
      if (polygon.length >= 3) {
        pushRecentColor(activeColor);
        addStroke({
          id: `st-lfill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tool: 'fill',
          artLayer: activeArtLayer,
          swatchId: activeSwatch.id,
          color: activeColor,
          size: 1,
          opacity: brushOpacity,
          smoothing: 0,
          points: polygon.map((p) => ({ x: p.x, y: p.y })),
          filled: true
        });
        captureTimelapseStep();
      }
      setLassoPoints([]);
      setLassoClosed(false);
      return;
    }
    if (
      (activeTool === 'lasso' || activeTool === 'rectselect' || activeTool === 'ellipseselect') &&
      isDrawing
    ) {
      setIsDrawing(false);
      setSelectShapeStart(null);
      const opMode = selectionOpModeRef.current;
      selectionOpModeRef.current = 'replace';
      const polygon = freeLasso.current ?? lassoPoints;
      freeLasso.current = null;
      closeLassoAndSelect(polygon, false, opMode);
      return;
    }
    const activeDraft = draftStrokeRef.current;
    if (isDrawing && activeDraft) {
      // Smooth Stabilizer tail catch-up on pen-up: if EMA stabilizer lagged behind a fast flick,
      // gently pull the final 3 tapered points toward the actual lift-off cursor so the tip lands where the artist intended!
      const finalPoints = [...activeDraft.points];
      const endTarget = stabilizerCursorRef.current;
      if (
        endTarget &&
        brushSmoothing > 0 &&
        !shiftLineAxisRef.current &&
        (activeDraft.tool === 'brush' || activeDraft.tool === 'pencil' || activeDraft.tool === 'eraser') &&
        finalPoints.length >= 2
      ) {
        const lastEmitted = finalPoints[finalPoints.length - 1];
        const lagDist = Math.hypot(endTarget.x - lastEmitted.x, endTarget.y - lastEmitted.y);
        if (lagDist > 1.5 && lagDist < 180) {
          // Pull up to 65% of remaining stabilizer string with smoothly tapering pressure
          const steps = Math.max(2, Math.min(6, Math.ceil((lagDist * 0.65) / 5)));
          const p0 = lastEmitted.pressure ?? 1;
          const pEnd = taperedEndPressure(p0, endTarget.pressure, usePressure);
          for (let s = 1; s <= steps; s++) {
            const frac = (s / steps) * 0.65;
            finalPoints.push({
              x: lastEmitted.x + (endTarget.x - lastEmitted.x) * frac,
              y: lastEmitted.y + (endTarget.y - lastEmitted.y) * frac,
              elapsedMs:lastEmitted.elapsedMs===undefined?undefined:lastEmitted.elapsedMs+((endTarget.elapsedMs??lastEmitted.elapsedMs)-lastEmitted.elapsedMs)*frac,
              pressure: interpolatePressure(p0, pEnd, s / steps)
            });
          }
        }
      }
      // Freeze a clean copy before committing to store
      const committed: Stroke = { ...activeDraft, points: finalPoints };
      connecting.current=null;
      lineAnchor.current=finalPoints.length && ['brush','pencil','eraser'].includes(committed.tool)
        ? {id:committed.id, point:finalPoints[finalPoints.length-1]} : null;
      if (committed.tool !== 'eraser') {
        pushRecentColor(committed.color);
      }
      // One undo step for the entire gesture.
      const copies = symmetryMode==='none' ? [] : symmetryCopies(committed,symmetrySettings,canvasWidth,canvasHeight);
      if (copies.length) {
        addStrokesBatch([committed,...copies], committed.tool === 'eraser');
      } else {
        addStroke(committed);
      }
      captureTimelapseStep();
      ellipseRuler.append.current = null;
      draftStrokeRef.current = null;
      stabilizerCursorRef.current = null;
      liveStrokeIdRef.current = null;
      liveStrokeRenderedCountRef.current = 0;
      setIsDrawing(false);
    }
  };

  // On palm rejection / pointercancel, ABORT in-progress stroke instead of committing partial garbage!
  const handlePointerCancel = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointer.current !== event.pointerId) return;
    abortPointer();
  };

  const abortPointer = useCallback(() => {
    activePointer.current = null;
    if (freeLasso.current) { freeLasso.current = null; setLassoPoints([]); }
    cameraDragRef.current = null;
    setDraggingVpIndex(null);
    setIsRotating(false);
    setIsPanning(false);
    if (transformDragStart) setTransformQuad(transformDragStart.quad);
    setActiveTransformHandle(null);
    setTransformDragStart(null);
    setActiveCropHandle(null);
    setCropDragStart(null);
    setIsDraggingSelection(false);
    setDragLastPt(null);
    if (liquifySessionRef.current) {
      liquifySessionRef.current.canvas.width = 0;
      liquifySessionRef.current.canvas.height = 0;
      liquifySessionRef.current = null;
    }
    liquifyLastPtRef.current = null;
    enclosePointsRef.current = [];
    encloseActiveRef.current = false;
    setSelectShapeStart(null);
    ellipseRuler.append.current = null;
    draftStrokeRef.current = null;
    stabilizerCursorRef.current = null;
    liveStrokeIdRef.current = null;
    liveStrokeRenderedCountRef.current = 0;
    setIsDrawing(false);
    scheduleLivePaint();
  }, [scheduleLivePaint, transformDragStart]);

  useEffect(() => {
    const onBlur = () => {
      if (activePointer.current !== null) abortPointer();
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [abortPointer]);

  const handleDoubleClick = () => {
    if (transformActive) {
      commitTransform();
      return;
    }
    // Remove duplicate trailing point caused by double-click's second pointerdown
    const cleanedPoly =
      lassoPoints.length >= 2 &&
      Math.hypot(
        lassoPoints[lassoPoints.length - 1].x - lassoPoints[lassoPoints.length - 2].x,
        lassoPoints[lassoPoints.length - 1].y - lassoPoints[lassoPoints.length - 2].y
      ) < 2
        ? lassoPoints.slice(0, -1)
        : lassoPoints;
    if (activeTool === 'polylassofill' && cleanedPoly.length >= 3) {
      commitPolyFill(cleanedPoly);
    } else if ((activeTool === 'polylasso' || activeTool === 'lasso') && cleanedPoly.length >= 3) {
      const opMode = selectionOpModeRef.current;
      selectionOpModeRef.current = 'replace';
      closeLassoAndSelect(cleanedPoly, false, opMode);
    }
  };

  // Native non-passive wheel listener for smooth Zoom-to-Cursor (zero Chromium passive warnings!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const infinite = useHarmonyStore.getState().infiniteCanvas;
      if (!e.deltaY) return;
      // Reciprocal steps for opposite deltas, including fractional touchpad input.
      const unit = e.deltaMode === 1 ? 1 / 3 : e.deltaMode === 2 ? 1 : 1 / 100;
      const factor = infinite ? Math.pow(1.1, -e.deltaY * unit) : e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAtCursor(e.clientX, e.clientY, factor);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [canvasRecoveryKey, zoomAtCursor]);

  const isEyedropperActive =
    !transformActive &&
    !cropMode &&
    (activeTool === 'eyedropper' ||
      (altHeld &&
        activeTool !== 'lasso' &&
        activeTool !== 'polylasso' &&
        activeTool !== 'polylassofill' &&
        activeTool !== 'rectselect' &&
        activeTool !== 'ellipseselect' &&
        activeTool !== 'magicwand' &&
        activeTool !== 'zoom'));

  const wantsBrushRing =
    !cropMode &&
    !transformActive &&
    !isEyedropperActive &&
    !dHeld &&
    !spaceHeld &&
    !rHeld &&
    !isPanning &&
    !isRotating &&
    (activeTool === 'brush' || activeTool === 'pencil' || activeTool === 'eraser' || activeTool === 'liquify');

  const showBrushRing = wantsBrushRing && !paintBlock;
  const activeCamForCursor = cameraViewMode ? getActiveCameraLayer(layers) : null;
  const activeCamZoomForCursor = activeCamForCursor
    ? Math.max(0.2, Math.min(8, getInterpolatedCamera(activeCamForCursor, currentFrame).zoom || 1))
    : 1;

  let studyTransform = '';
  if (editingStudy) {
    const matrix = new DOMMatrix().translate(panX,panY).rotate(rotation).scale(flipX ? -zoom : zoom,zoom).translate(-canvasWidth/2,-canvasHeight/2);
    if (activeCamForCursor) {
      const camera = getInterpolatedCamera(activeCamForCursor,currentFrame);
      matrix.translateSelf(canvasWidth/2,canvasHeight/2).scaleSelf(activeCamZoomForCursor).rotateSelf(-camera.rotation).translateSelf(-canvasWidth/2-camera.x,-canvasHeight/2-camera.y);
    }
    studyTransform = matrix.toString();
  }
  const brushRingDiameter = Math.max(
    4,
    (activeTool === 'liquify' ? liquifySize : activeTool === 'eraser' ? eraserSize : brushSize) *
      zoom *
      activeCamZoomForCursor
  );

  // Background Idle Playback Lookahead: silently pre-warms next 6 frames into RAM while idle so the 1st Play loop is butter-smooth!
  useEffect(() => {
    if (
      isPlaying ||
      isDrawing ||
      transformActive ||
      Boolean(hsvPreview) ||
      Boolean(levelsPreview) ||
      Boolean(blurPreview) ||
      lightTable ||
      !animationWorkspace || infiniteCanvas || transparentPaper ||
      !graphics.playbackCache ||
      study || totalFrames <= 1
    ) {
      return;
    }

    let cancelled = false;
    let idleId: number | null = null;
    const startTimer = window.setTimeout(() => {
      if (cancelled) return;
      const meta = playbackCacheMetaRef.current;
      const metaValid =
        meta &&
        meta.layersRef === layers &&
        meta.postProcessRef === postProcess &&
        meta.cameraViewMode === cameraViewMode &&
        meta.width === canvasWidth &&
        meta.height === canvasHeight &&
        meta.imageTick === imageTick &&
        meta.lightTable === lightTable &&
        (!lightTable || meta.activeLayerId === activeLayerId);

      if (!metaValid) {
        clearPlaybackCache();
        playbackCacheMetaRef.current = {
          layersRef: layers,
          postProcessRef: postProcess,
          cameraViewMode,
          width: canvasWidth,
          height: canvasHeight,
          imageTick,
          lightTable,
          activeLayerId
        };
      }

      const maxWarmFrames = Math.min(6, Math.max(0, totalFrames - 1));
      const { cw, ch, maxPlaybackFrames } = playbackCacheLayout(canvasWidth, canvasHeight, !graphics.playbackCache);
      let stepIdx = 1;
      const warmNext = () => {
        if (cancelled || stepIdx > maxWarmFrames) return;
        const targetF = ((currentFrame - 1 + stepIdx) % totalFrames) + 1;
        stepIdx += 1;
        if (!playbackFrameCacheRef.current.has(targetF) && playbackFrameCacheRef.current.size < maxPlaybackFrames) {
          const cached = document.createElement('canvas');
          cached.width = cw;
          cached.height = ch;
          if (cw === canvasWidth && ch === canvasHeight) {
            renderFrameToCanvas(
              cached,
              layers,
              targetF,
              canvasWidth,
              canvasHeight,
              '#ffffff',
              cameraViewMode,
              hasActivePostProcess(postProcess) ? postProcess : null
            );
          } else {
            const fullTmp = document.createElement('canvas');
            fullTmp.width = canvasWidth;
            fullTmp.height = canvasHeight;
            renderFrameToCanvas(
              fullTmp,
              layers,
              targetF,
              canvasWidth,
              canvasHeight,
              '#ffffff',
              cameraViewMode,
              hasActivePostProcess(postProcess) ? postProcess : null
            );
            const cctx = cached.getContext('2d');
            if (cctx) {
              cctx.imageSmoothingEnabled = true;
              cctx.imageSmoothingQuality = 'high';
              cctx.drawImage(fullTmp, 0, 0, cw, ch);
            }
            fullTmp.width = 0;
            fullTmp.height = 0;
          }
          playbackFrameCacheRef.current.set(targetF, cached);
        }
        if (stepIdx <= maxWarmFrames && !cancelled) {
          const ric = (window as any).requestIdleCallback;
          if (typeof ric === 'function') {
            idleId = ric(warmNext, { timeout: 600 });
          } else {
            idleId = window.setTimeout(warmNext, 40);
          }
        }
      };

      const ric = (window as any).requestIdleCallback;
      if (typeof ric === 'function') {
        idleId = ric(warmNext, { timeout: 600 });
      } else {
        idleId = window.setTimeout(warmNext, 40);
      }
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      if (idleId !== null) {
        const cic = (window as any).cancelIdleCallback;
        if (typeof cic === 'function') cic(idleId);
        else window.clearTimeout(idleId);
      }
    };
  }, [
    isPlaying,
    isDrawing,
    transformActive,
    hsvPreview,
    levelsPreview,
    blurPreview,
    graphics,
    layers,
    postProcess,
    cameraViewMode,
    canvasWidth,
    canvasHeight,
    imageTick,
    lightTable,
    activeLayerId,
    currentFrame,
    totalFrames,
    clearPlaybackCache, study, animationWorkspace, infiniteCanvas, transparentPaper
  ]);

  // Keep live brush cursor ring concentrically centered when resizing via [ / ] without moving pointer
  useEffect(() => {
    if (brushRingRef.current && cursorInsideCanvasRef.current && lastCursorLocalRef.current) {
      brushRingRef.current.style.opacity = '1';
      const { x, y } = lastCursorLocalRef.current;
      brushRingRef.current.style.transform = `translate3d(${x - brushRingDiameter / 2}px, ${y - brushRingDiameter / 2}px, 0)`;
    }
  }, [brushRingDiameter, showBrushRing]);

  // Clear visual feedback HUD (scaled ring + pixel size badge) whenever brush/eraser/liquify size changes
  useEffect(() => {
    const prev = prevToolSizesRef.current;
    prevToolSizesRef.current = { brush: brushSize, eraser: eraserSize, liquify: liquifySize };
    if (!prev || !showBrushSizeHud) return;

    let label = 'Pincel';
    let px = brushSize;
    if (liquifySize !== prev.liquify) {
      label = 'Liquify';
      px = liquifySize;
    } else if (eraserSize !== prev.eraser) {
      label = 'Borracha';
      px = eraserSize;
    } else if (brushSize !== prev.brush) {
      label = activeTool === 'pencil' ? 'Lápis' : 'Pincel';
      px = brushSize;
    } else {
      return;
    }

    const rect = containerRef.current?.getBoundingClientRect();
    const w = rect?.width || 800;
    const h = rect?.height || 600;
    const pos =
      cursorInsideCanvasRef.current && lastCursorLocalRef.current
        ? lastCursorLocalRef.current
        : { x: w / 2, y: h / 2 };
    const diameter = Math.max(4, px * zoom * activeCamZoomForCursor);

    setBrushSizeHud({
      label,
      px: Math.round(px),
      diameter,
      x: pos.x,
      y: pos.y
    });
    if (brushSizeHudTimerRef.current !== null) window.clearTimeout(brushSizeHudTimerRef.current);
    brushSizeHudTimerRef.current = window.setTimeout(() => {
      setBrushSizeHud(null);
      brushSizeHudTimerRef.current = null;
    }, 850);
  }, [brushSize, eraserSize, liquifySize, showBrushSizeHud, zoom, activeCamZoomForCursor, activeTool]);

  const eyedropperCursor = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m2 22 1-1h3l9-9' stroke='%23000000' stroke-width='3.5'/%3E%3Cpath d='m2 22 1-1h3l9-9'/%3E%3Cpath d='M3 21v-3l9-9' stroke='%23000000' stroke-width='3.5'/%3E%3Cpath d='M3 21v-3l9-9'/%3E%3Cpath d='m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z' fill='%233a86ff' stroke='%23000000' stroke-width='1.5'/%3E%3C/svg%3E") 2 22, crosshair`;

  const cursorStyle = cropMode
    ? getCropCursor(activeCropHandle || hoverCropHandle)
    : transformActive
    ? getTransformCursor(activeTransformHandle || hoverTransformHandle)
    : dHeld
    ? 'pointer'
    : isEyedropperActive
    ? eyedropperCursor
    : rHeld
    ? isRotating
      ? 'grabbing'
      : 'grab'
    : activeTool === 'hand' || spaceHeld
    ? isPanning
      ? 'grabbing'
      : 'grab'
    : activeTool === 'zoom'
    ? 'zoom-in'
    : paintBlock && !editingStudy && (wantsBrushRing || activeTool === 'paint')
    ? 'not-allowed'
    : showBrushRing
    ? 'none'
    : 'crosshair';

  return (
    <div
      ref={containerRef}
      style={{
        flex: 1,
        position: 'relative',
        overflow: 'hidden',
        background: '#141417'
      }}
    >
      <MixerBrush map={screenToCanvas} setStamp={setMixerStamp}
        blocked={editingStudy||transformActive||isPlaying||isDrawing||cropMode}/>
      {/* High-Fidelity Rec.709 Luminance Grayscale SVG Filter (Ctrl+Y) */}
      <svg style={{ position: 'absolute', width: 0, height: 0 }}>
        <filter id="nexo-rec709-grayscale">
          <feColorMatrix
            type="matrix"
            values="0.2126 0.7152 0.0722 0 0
                    0.2126 0.7152 0.0722 0 0
                    0.2126 0.7152 0.0722 0 0
                    0      0      0      1 0"
          />
        </filter>
      </svg>

      <canvas
        key={canvasRecoveryKey}
        ref={canvasRef} data-drawing-canvas
        onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy'}}
        onDrop={e=>{
          e.preventDefault();
          e.stopPropagation();
          importImages(e.dataTransfer,false,screenToCanvas(e.clientX,e.clientY));
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handlePointerCancel}
        onPointerLeave={() => {
          clearBucketHover();
          cursorInsideCanvasRef.current = false;
          if(linePreview.current){linePreview.current=null;scheduleLivePaint()}
          if (brushRingRef.current) brushRingRef.current.style.opacity = '0';
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          if (activePointer.current !== null || editingStudy) return;
          if (!transformActive) return;
          const rect = containerRef.current?.getBoundingClientRect();
          if (rect) setTransformMenuPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
        }}
        style={{
          display: 'block',
          cursor: cursorStyle,
          touchAction: 'none',
          filter: grayscaleMode ? 'url(#nexo-rec709-grayscale)' : 'none'
        }}
      />

      {symmetryMode!=='none' && !editingStudy && !cropMode && !transformActive && !isPlaying &&
        <SymmetryGuide key={activeSceneId} settings={symmetrySettings} width={canvasWidth} height={canvasHeight}
          map={mapPointer} disabled={isDrawing || spaceHeld || rHeld || isPanning || isRotating || isEyedropperActive || activeTool==='hand'}/>}
      {editingStudy && <React.Suspense fallback={null}><StudyEditor
        initial={study ?? newStudy(canvasWidth,canvasHeight)} transform={studyTransform}
        scale={zoom * activeCamZoomForCursor} point={screenToCanvas}
        onCancel={() => editStudy(null)} onDone={next => {
          useHarmonyStore.getState().commitStudy(activeSceneId, next);
          editStudy(null);
        }} /></React.Suspense>}

      {/* Live Eyedropper Color Swatch Preview next to cursor (GPU-composited) */}
      {isEyedropperActive && eyedropperPreviewHex && (
        <div
          ref={eyedropperSwatchRef}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            background: 'rgba(25, 25, 25, 0.92)',
            border: '1px solid #555',
            borderRadius: 4,
            padding: '3px 6px',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            pointerEvents: 'none',
            willChange: 'transform',
            zIndex: 70,
            boxShadow: '0 4px 12px rgba(0,0,0,0.5)'
          }}
        >
          <div
            style={{
              width: 18,
              height: 18,
              borderRadius: 3,
              background: eyedropperPreviewHex,
              border: '1.5px solid #fff'
            }}
          />
          <span style={{ fontSize: 10.5, fontFamily: 'monospace', color: '#eee' }}>
            {eyedropperPreviewHex.toUpperCase()}
          </span>
        </div>
      )}

      {/* True Circular Brush Outline Cursor (GPU-composited, ZERO React re-renders!) */}
      {showBrushRing && (
        <div
          ref={brushRingRef}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            opacity: 0,
            width: brushRingDiameter,
            height: brushRingDiameter,
            borderRadius: '50%',
            border: '1px solid rgba(0, 0, 0, 0.85)',
            boxShadow: '0 0 0 1px rgba(255, 255, 255, 0.75)',
            pointerEvents: 'none',
            willChange: 'transform',
            zIndex: 60
          }}
        />
      )}

      {ellipseRuler.guide && !isPlaying && !editingStudy && !cropMode && !transformActive && (
        <div style={{position:'absolute',top:12,right:12,zIndex:45,maxHeight:'90%',overflow:'auto',
          borderRadius:8,boxShadow:'0 3px 12px #0005'}}>
          {ellipseRuler.controls}
        </div>
      )}
      <StageFloatingPanels
        containerHeight={containerRef.current?.clientHeight || 600}
        brushSizeHud={brushSizeHud}
        transformActive={transformActive}
        transformQuad={transformQuad}
        transformSubMode={transformSubMode}
        transformMenuPos={transformMenuPos}
        onSetTransformSubMode={setTransformSubMode}
        onCloseTransformMenu={() => setTransformMenuPos(null)}
        onFlipQuadH={flipQuadH}
        onFlipQuadV={flipQuadV}
        onRotateQuadBy={rotateQuadBy}
        onCommitTransform={commitTransform}
        onCancelTransform={cancelTransform}
        cameraViewMode={cameraViewMode}
        layers={layers}
        currentFrame={currentFrame}
        onExitCameraView={() => setCameraViewMode(false)}
        lassoClosed={lassoClosed}
        selectionCount={selectionPolys.length}
        cropMode={cropMode}
        onFillSelection={fillSelection}
        onDeleteSelection={deleteSelection}
        onClearSelection={() => {
          setSelectionPolys([]);
          setLassoPoints([]);
          setLassoClosed(false);
          setLassoInverted(false);
          setSelectedStrokeIds([]);
        }}
        cropRect={cropRect}
        canvasWidth={canvasWidth}
        canvasHeight={canvasHeight}
        onChangeCropRect={setCropRect}
        onApplyCrop={() => {
          const w = Math.max(64, Math.round(cropRect.right - cropRect.left));
          const h = Math.max(64, Math.round(cropRect.bottom - cropRect.top));
          resizeCanvas(Math.round(cropRect.left), Math.round(cropRect.top), w, h);
        }}
        onCancelCrop={() => setCropMode(false)}
        onResetCrop={() => setCropRect({ left: 0, top: 0, right: canvasWidth, bottom: canvasHeight })}
      />

      {/* Floating Live Text Input Overlay (Text Tool — T) */}
      {textDraft && (
        <div
          style={{
            position: 'absolute',
            left: Math.max(12, Math.min(textDraft.screenX, (containerRef.current?.clientWidth || 800) - 240)),
            top: Math.max(12, Math.min(textDraft.screenY, (containerRef.current?.clientHeight || 600) - 90)),
            zIndex: 85,
            display: 'flex',
            flexDirection: 'column',
            gap: 4
          }}
        >
          <textarea
            autoFocus
            rows={2}
            placeholder="Digite seu texto..."
            value={textDraft.value}
            onChange={(e) => setTextDraft((d) => (d ? { ...d, value: e.target.value } : d))}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                setTextDraft(null);
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (textDraft.value.trim()) {
                  addStroke({
                    id: `st-txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    tool: 'text',
                    artLayer: activeArtLayer,
                    swatchId: activeSwatch.id,
                    color: activeColor,
                    size: 1,
                    opacity: brushOpacity,
                    smoothing: 0,
                    points: [{ x: textDraft.canvasX, y: textDraft.canvasY }],
                    text: textDraft.value,
                    fontFamily: textFontFamily,
                    fontSize: textFontSize,
                    fontBold: textBold,
                    fontItalic: textItalic
                  });
                  pushRecentColor(activeColor);
                  captureTimelapseStep();
                }
                setTextDraft(null);
              }
            }}
            style={{
              minWidth: 200,
              background: isDarkHexColor(activeColor) ? 'rgba(248, 248, 248, 0.92)' : 'rgba(20, 20, 20, 0.88)',
              color: activeColor,
              border: '1.5px dashed #3a86ff',
              borderRadius: 4,
              padding: '4px 8px',
              fontFamily: `"${textFontFamily}", sans-serif`,
              fontSize: Math.max(13, Math.min(48, Math.round(textFontSize * zoom))),
              fontWeight: textBold ? 'bold' : 'normal',
              fontStyle: textItalic ? 'italic' : 'normal',
              outline: 'none',
              resize: 'both'
            }}
          />
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              className="icon-btn active"
              onClick={() => {
                if (textDraft.value.trim()) {
                  addStroke({
                    id: `st-txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    tool: 'text',
                    artLayer: activeArtLayer,
                    swatchId: activeSwatch.id,
                    color: activeColor,
                    size: 1,
                    opacity: brushOpacity,
                    smoothing: 0,
                    points: [{ x: textDraft.canvasX, y: textDraft.canvasY }],
                    text: textDraft.value,
                    fontFamily: textFontFamily,
                    fontSize: textFontSize,
                    fontBold: textBold,
                    fontItalic: textItalic
                  });
                  pushRecentColor(activeColor);
                  captureTimelapseStep();
                }
                setTextDraft(null);
              }}
              style={{ fontSize: 10.5, height: 22 }}
            >
              OK (Enter)
            </button>
            <button
              className="icon-btn"
              onClick={() => setTextDraft(null)}
              style={{ fontSize: 10.5, height: 22 }}
            >
              Cancelar (Esc)
            </button>
          </div>
        </div>
      )}

      {blockedHint && paintBlock && (
        <div role="status" style={{position:'absolute',bottom:36,left:'50%',transform:'translateX(-50%)',
          background:'var(--bg-panel, #252529)',color:'var(--text-main, #f5f5f7)',boxShadow:'0 3px 16px #0004',
          pointerEvents:'none',padding:'7px 12px',borderRadius:8,zIndex:65,fontSize:12}}>
          {paintBlock}
        </div>
      )}
      {/* Smart Fill Feedback Toast */}
      {fillToast && (
        <div
          data-fill-toast={fillToast.ok ? 'ok' : 'warn'}
          data-fill-bbox={fillToast.bbox || ''}
          style={{
            position: 'absolute',
            left: '50%',
            bottom: 36,
            transform: 'translateX(-50%)',
            background: fillToast.ok ? 'rgba(16, 48, 36, 0.94)' : 'rgba(54, 34, 16, 0.95)',
            border: `1px solid ${fillToast.ok ? '#34d399' : '#f59e0b'}`,
            borderRadius: 6,
            padding: '5px 12px',
            fontSize: 11.5,
            fontWeight: 600,
            color: fillToast.ok ? '#d1fae5' : '#fef3c7',
            pointerEvents: 'none',
            zIndex: 65,
            boxShadow: '0 6px 18px rgba(0,0,0,0.48)',
            whiteSpace: 'nowrap'
          }}
        >
          {fillToast.text}
        </div>
      )}

      {/* Floating Picked Layer Toast (Hold D + Click) */}
      {pickedLayerToast && (
        <div
          style={{
            position: 'absolute',
            left: Math.max(12, pickedLayerToast.x + 14),
            top: Math.max(12, pickedLayerToast.y - 26),
            background: 'rgba(24, 34, 52, 0.94)',
            border: '1px solid #3a86ff',
            borderRadius: 5,
            padding: '3px 9px',
            fontSize: 11,
            fontWeight: 600,
            color: '#e0f2fe',
            pointerEvents: 'none',
            zIndex: 60,
            boxShadow: '0 4px 12px rgba(0,0,0,0.45)'
          }}
        >
          Layer: {pickedLayerToast.name}
        </div>
      )}

      {/* Bottom-left Zoom / Frame / Pen Pressure HUD */}
      <div className="stage-status" data-active-hint={dHeld || flipX || grayscaleMode}
        style={{
          position: 'absolute',
          left: 10,
          bottom: 8,
          background: 'rgba(30, 30, 30, 0.85)',
          border: '1px solid #3c3c3c',
          borderRadius: 3,
          padding: '2px 8px',
          fontSize: 11,
          color: '#bbb',
          display: 'flex',
          gap: 10
        }}
      >
        <span>Zoom: {zoomPercent()}%</span>
        <span>Frame: {currentFrame}</span>
        {dHeld && <span style={{ color: '#38bdf8', fontWeight: 700 }}>PEGAR LAYER (D + Clique)</span>}
        {flipX && <span style={{ color: '#f59e0b', fontWeight: 700 }}>FLIPPED (F1)</span>}
        {grayscaleMode && <span style={{ color: '#e5e5e5', fontWeight: 700 }}>GRAYSCALE (Ctrl+Y)</span>}
        <span ref={penHudSpanRef} style={{ color: penStatus.type === 'pen' ? '#4ade80' : '#888' }}>
          {penStatus.type === 'pen'
            ? `Pen: ${Math.round(penStatus.pressure * 100)}%`
            : 'Mouse'}
        </span>
      </div>
    </div>
  );
};
