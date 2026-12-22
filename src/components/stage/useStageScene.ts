import { eraseTargets } from '../../store/eraseTargets';
import { useMemo } from 'react';
import { originalLayers } from '../ComparePost';
import { useStudio } from '../../store/illustration';
import { orderedPaper } from '../../utils/orderedPaper';
import { paperOpacity } from '../../utils/canvasPaper';
import { usePostComparison } from '../canvas/postComparison';
import { resolveGraphics } from '../../utils/graphicsProfiles';
import { useTimelapseCapture } from '../canvas/useTimelapseCapture';
import { isWarmup } from '../../store/isWarmup';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../../store/useHarmonyStore';

export function useStageScene() {
  const values = useHarmonyStore(
    useShallow((s) => ({
      canvasWidth: s.canvasWidth,
      canvasHeight: s.canvasHeight,
      layers: s.layers,
      activeLayerId: s.activeLayerId,
      selectedLayerIds: s.selectedLayerIds,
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
      brushOpacity: s.activeTool === 'paint' || s.activeTool === 'enclosefill' ? s.bucketOpacity : s.brushOpacity,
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
      bucketExpand: s.activeTool === 'magicwand' ? s.wandExpand : s.bucketExpand,
      bucketCloseGap: s.activeTool === 'magicwand' ? s.wandCloseGap : s.bucketCloseGap,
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
      performanceMode: s.performanceMode,
      customGraphics: s.customGraphics,
      showBrushSizeHud: s.showBrushSizeHud,
      selectionRevision: s.selectionRevision,
      invertSelectionTrigger: s.invertSelectionTrigger
    }))
  );

  const { timelapseRecording, performanceMode, customGraphics, swatches, activeSwatchId } = values;
  // Actions are stable function references — read once via getState()
  const {
    setPan,
    setRotation,
    setActiveColor,
    pushRecentColor,
    setCropMode,
    resizeCanvas,
    addStroke,
    addStrokesBatch,
    pushUndoSnapshot,
    moveStrokes,
    replaceStrokes,
    setFrameStrokes,
    setActiveLayer,
    setClipboardStrokes,
    setActiveSelectionPoly,
    setCameraKeyframe,
    setCameraViewMode
  } = useHarmonyStore.getState();

  const comparingPost = usePostComparison((s) => s.owner !== null);
  const preview = usePostComparison(s=>s.preview);
  const layers = useMemo(() => comparingPost ? originalLayers(values.layers) : preview?.(values.layers) ?? values.layers,
    [comparingPost, preview, values.layers]);

  const eraseIds = useMemo(() => eraseTargets({ layers, activeLayerId: values.activeLayerId,
    selectedLayerIds: values.selectedLayerIds, currentFrame: values.currentFrame }),
    [layers, values.activeLayerId, values.selectedLayerIds, values.currentFrame]);
  const orderedPaperId = useMemo(() => orderedPaper(layers)?.id, [layers]);
  const paperAlpha = useHarmonyStore(s => orderedPaperId ? 0 : paperOpacity(s));
  const transparentPaper = paperAlpha < 1;
  const animationWorkspace = useStudio((s) => s.workspace === 'animation');
  const infiniteCanvas = useHarmonyStore((s) => s.infiniteCanvas);

  const graphics = resolveGraphics(performanceMode, customGraphics);
  const isEcoMode = !graphics.layerCache;

  const captureTimelapseStep = useTimelapseCapture(timelapseRecording);

  const activeSwatch = swatches.find((s) => s.id === activeSwatchId) || swatches[0];

  return {
    ...values,
    eraseIds,
    readSelection: useHarmonyStore.getState,
    layers,
    isEcoMode,
    graphics,
    setActiveSelectionPoly,
    captureTimelapseStep,
    resizeCanvas,
    setCropMode,
    activeSwatch,
    addStroke,
    pushRecentColor,
    addStrokesBatch,
    replaceStrokes,
    infiniteCanvas,
    setClipboardStrokes,
    transparentPaper,
    paperAlpha,
    orderedPaperId,
    comparingPost,
    setActiveColor,
    setActiveLayer,
    pushUndoSnapshot,
    setRotation,
    setPan,
    setCameraKeyframe,
    moveStrokes,
    setFrameStrokes,
    animationWorkspace,
    setCameraViewMode
  };
}
