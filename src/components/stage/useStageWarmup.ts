import { artworkLayers } from '../../store/layerPresentation';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStudyPreview } from './useStudyPreview';
import type { useStageSurfaces } from './useStageSurfaces';
import { schedulePlaybackWarmup } from '../canvas/playbackWarmup';
import { useEffect } from 'react';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'isDrawing'>;
  transformState: Pick<ReturnType<typeof useStageTransform>, 'transformActive'>;
  studyView: Pick<ReturnType<typeof useStudyPreview>, 'study'>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'playback' | 'imageTick'>;
};

export function useStageWarmup({ scene, gesture, transformState, studyView, surfaces }: Inputs) {
  const {
    animationWorkspace,
    graphics,
    totalFrames,
    isPlaying,
    hsvPreview,
    levelsPreview,
    blurPreview,
    lightTable,
    infiniteCanvas,
    transparentPaper,
    layers: documentLayers,
    postProcess,
    cameraViewMode,
    canvasWidth,
    canvasHeight,
    activeLayerId,
    currentFrame
  } = scene;
  const layers = artworkLayers(documentLayers);
  const { isDrawing } = gesture;
  const { transformActive } = transformState;
  const { study } = studyView;
  const { playback, imageTick } = surfaces;

  const allowWarmup =
    animationWorkspace &&
    graphics.playbackCache &&
    totalFrames > 1 &&
    !isPlaying &&
    !isDrawing &&
    !transformActive &&
    !hsvPreview &&
    !levelsPreview &&
    !blurPreview &&
    !lightTable &&
    !infiniteCanvas &&
    !transparentPaper &&
    !study;
  useEffect(() => {
    if (!allowWarmup) return;
    return schedulePlaybackWarmup(playback, {
      layers,
      postProcess,
      cameraViewMode,
      width: canvasWidth,
      height: canvasHeight,
      imageTick,
      activeLayerId,
      currentFrame,
      totalFrames
    });
  }, [
    allowWarmup,
    playback,
    layers,
    postProcess,
    cameraViewMode,
    canvasWidth,
    canvasHeight,
    imageTick,
    activeLayerId,
    currentFrame,
    totalFrames
  ]);
}
