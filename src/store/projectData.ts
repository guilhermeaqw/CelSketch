import type { HarmonyProjectData } from '../types/harmony';
import type { HarmonyState } from './types';

// Keep optional legacy fields explicit in the current writer.
type ProjectFields = { [K in keyof Required<HarmonyProjectData>]: HarmonyProjectData[K] };

export function projectData(s: HarmonyState) {
  return {
    version: '27.2.0',
    name: s.projectName,
    symmetrySettings:s.symmetrySettings, symmetryMode:s.symmetryMode,infiniteCanvas:s.infiniteCanvas,
    dpi:s.openScenes.find(scene=>scene.id===s.activeSceneId)?.dpi,
    layerPaper:s.openScenes.find(scene=>scene.id===s.activeSceneId)?.layerPaper,
    width: s.canvasWidth,
    height: s.canvasHeight,
    fps: s.fps,
    totalFrames: s.totalFrames,
    playStart: s.playStart,
    playEnd: s.playEnd,
    timelineMarkers: s.timelineMarkers,
    audioTrackPath: s.audioTrack?.filePath || null,
    postProcess: s.postProcess,
    referenceBoard: s.referenceBoard,
    study: s.study,
    sceneNotes: s.sceneNotes,
    swatches: s.swatches,
    layers: s.layers
  } satisfies ProjectFields;
}
