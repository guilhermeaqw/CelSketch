import { pixelRevision } from '../../store/layerPresentation.ts';
import type { Inputs } from './useStagePaint';

// The dependency list behind useStagePaint's paint revision: every paint
// input that describes the retained frame. Draft-only controls schedule
// paint independently, so touching the pen can seed from the idle frame.
export function stagePaintRevisionDeps(
  { scene, gesture, surfaces, transformState, studyView, ruler, bucket, selection, crop }: Inputs,
  detached: boolean, includePan=true, includeLayers=true
) {
  const previewInk = !!bucket.bucketMask ||
    (scene.activeTool === 'polylassofill' && selection.lassoPoints.length >= 2);
  return [
    ruler.ellipseRuler.guide,
    scene.infiniteCanvas,
    scene.transparentPaper,
    scene.paperAlpha,
    bucket.bucketMask,
    scene.bucketBehind,
    surfaces.canvasRecoveryKey,
    scene.canvasWidth,
    scene.canvasHeight,
    includeLayers && pixelRevision(scene.layers),
    scene.activeSceneId,
    scene.currentFrame,
    scene.isPlaying,
    scene.zoom,
    includePan && scene.panX, includePan && scene.panY, includePan && gesture.isPanning,

    scene.rotation,
    scene.flipX,
    scene.showGrid,
    scene.showCameraFrame,
    scene.showSafeArea,
    scene.cameraViewMode,
    scene.cameraGuides,
    scene.totalFrames,
    scene.lightTable,
    scene.onionSkin,
    scene.onionPrev,
    scene.onionNext,
    previewInk ? scene.brushOpacity : null,
    previewInk ? scene.activeColor : null,

    selection.lassoPoints.length ? selection.lassoPoints : null,
    !detached && selection.lassoClosed,
    !detached && selection.lassoInverted,
    selection.lassoCursor,
    scene.activeTool === 'polylasso' && !selection.lassoPoints.length ? 'lasso' : scene.activeTool,
    scene.encloseMode,
    scene.cropMode,
    crop.cropRect,
    transformState.transformActive,
    transformState.transformQuad,
    transformState.activeTransformHandle,
    transformState.transformSubMode,
    transformState.transformOrigStrokes,
    transformState.transformCuts,
    transformState.transformOrigBounds,
    transformState.mapStrokesToQuad,
    surfaces.imageTick,
    surfaces.viewportTick,
    studyView.study,
    studyView.studyImage,
    studyView.editingStudy,
    scene.perspectiveMode,
    scene.symmetryMode,
    scene.symmetrySettings,
    gesture.vanishingPoints,
    scene.hsvPreview,
    scene.levelsPreview,
    scene.blurPreview,
    scene.postProcess,
    scene.comparingPost,
    scene.isEcoMode,
    scene.graphics,
    detached ? null : selection.selectionPolys
  ];
}
