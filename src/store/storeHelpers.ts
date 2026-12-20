import { linkCopy } from '../utils/celIdentity.ts';
import type { ColourSwatch, DrawingLayer, Stroke } from '../types/harmony';
import type { HarmonyState, HistorySnapshot, SceneTab } from './types';

export {
  findCoveringCelStart,
  normalizeCelDurations,
  resolveEffectiveStrokes,
  shiftRecordKeys,
  splitCelDurationsAt
} from './celTiming';
export { loadUserPrefs, PREF_KEYS, savedPrefs, USER_PREFS_KEY } from './userPreferences';

export const DEFAULT_SWATCHES: ColourSwatch[] = [
  { id: 'sw-black', name: 'Line_Black', hex: '#141414', alpha: 1 },
  { id: 'sw-white', name: 'BG_White', hex: '#ffffff', alpha: 1 },
  { id: 'sw-sketch-blue', name: 'Sketch_Blue', hex: '#3b82f6', alpha: 0.75 },
  { id: 'sw-sketch-red', name: 'Rough_Red', hex: '#ef4444', alpha: 0.75 },
  { id: 'sw-skin', name: 'Skin_Base', hex: '#f5cfa0', alpha: 1 },
  { id: 'sw-skin-shadow', name: 'Skin_Shadow', hex: '#d9a06c', alpha: 1 },
  { id: 'sw-hair', name: 'Hair_Dark', hex: '#2d2436', alpha: 1 },
  { id: 'sw-shirt', name: 'Jacket_Teal', hex: '#14b8a6', alpha: 1 },
  { id: 'sw-accent', name: 'Accent_Gold', hex: '#f59e0b', alpha: 1 },
  { id: 'sw-sky', name: 'Sky_Cyan', hex: '#38bdf8', alpha: 1 }
];

export function createEmptyDrawing(id: string, name: string, frame = 1): DrawingLayer {
  return {
    id,
    name,
    type: 'drawing',
    visible: true,
    locked: false,
    solo: false,
    opacity: 1,
    tagColor: '#4f9cf9',
    frames: { [frame]: [] },
    nodeX: 160,
    nodeY: 110
  };
}

export const createDefaultLayers = (): DrawingLayer[] => [
  { ...createEmptyDrawing('layer-1', 'Background'), background: true }
];

// Share immutable stroke arrays between snapshots. Copy mutable layer metadata.
export const cloneLayers = (layers: DrawingLayer[], shareFrames = false): DrawingLayer[] =>
  layers.map((l) => ({
    ...l,
    frames: shareFrames ? l.frames : { ...l.frames },
    celDurations: l.celDurations ? { ...l.celDurations } : undefined,
    frameTags: l.frameTags ? { ...l.frameTags } : undefined,
    keyframes: l.keyframes ? { ...l.keyframes } : undefined,
    cameraKeyframes: l.cameraKeyframes ? { ...l.cameraKeyframes } : undefined,
    cameraEffects: l.cameraEffects ? l.cameraEffects.map((fx) => ({ ...fx })) : undefined,
    effects: l.effects ? { ...l.effects } : undefined
  }));

export function cloneStrokesWithNewIds(strokes: Stroke[], prefix = 'st-copy'): Stroke[] {
  const base = Date.now();
  const result = strokes.map((st, idx) => {
    const cloned = { ...st };
    cloned.id = `${prefix}-${base}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    return cloned;
  });
  linkCopy(strokes, result);
  return result;
}

export function makeSnapshot(s: HarmonyState): HistorySnapshot {
  return {
    selection: { polys:s.activeSelectionPolys, inverted:s.activeSelectionInverted },
    postProcess: s.postProcess,
    study: s.study,
    // Store edits replace layers and their metadata. Share the immutable version
    // across history; merge operations still use cloneLayers for writable copies.
    layers: s.layers,
    activeLayerId: s.activeLayerId,
    selectedLayerIds: [...s.selectedLayerIds],
    canvasWidth: s.canvasWidth,
    canvasHeight: s.canvasHeight,
    totalFrames: s.totalFrames,
    playStart: s.playStart,
    playEnd: s.playEnd
  };
}

export function hasAnyBlockingModal(s: Pick<
  HarmonyState,
  | 'hsvModalOpen'
  | 'levelsModalOpen'
  | 'blurModalOpen'
  | 'exportModalOpen'
  | 'settingsModalOpen'
  | 'newProjectModalOpen'
>): boolean {
  return Boolean(
    s.hsvModalOpen ||
      s.levelsModalOpen ||
      s.blurModalOpen ||
      s.exportModalOpen ||
      s.settingsModalOpen ||
      s.newProjectModalOpen
  );
}

export function sanitizeBucketReference(targetLayers: DrawingLayer[], prevBucketRef: string): string {
  if (prevBucketRef === 'all' || prevBucketRef === 'active' || prevBucketRef === 'other') {
    return prevBucketRef;
  }
  return targetLayers.some((l) => l.id === prevBucketRef) ? prevBucketRef : 'all';
}

export function resetTransientEditorState(targetLayers: DrawingLayer[], prevBucketRef: string) {
  return {
    isPlaying: false,
    activeSelectionPoly: null,
    activeSelectionPolys: null,
    activeSelectionInverted: false,
    hsvModalOpen: false,
    hsvPreview: null,
    levelsModalOpen: false,
    levelsPreview: null,
    blurModalOpen: false,
    blurPreview: null,
    exportModalOpen: false,
    settingsModalOpen: false,
    newProjectModalOpen: false,
    cropMode: false,
    cameraViewMode: false,
    bucketReference: sanitizeBucketReference(targetLayers, prevBucketRef)
  };
}

export function syncActiveTabInList(s: HarmonyState): SceneTab[] {
  return s.openScenes.map((sc) =>
    sc.id === s.activeSceneId
      ? {
          ...sc,
          name: s.projectName,
          path: s.projectPath,
          isDirty: s.isDirty,
          symmetrySettings:s.symmetrySettings, symmetryMode:s.symmetryMode,infiniteCanvas:s.infiniteCanvas,
          width: s.canvasWidth,
          height: s.canvasHeight,
          fps: s.fps,
          totalFrames: s.totalFrames,
          playStart: s.playStart,
          playEnd: s.playEnd,
          currentFrame: s.currentFrame,
          layers: s.layers,
          activeLayerId: s.activeLayerId,
          selectedLayerIds: s.selectedLayerIds,
          swatches: s.swatches,
          activeSwatchId: s.activeSwatchId,
          timelineMarkers: s.timelineMarkers,
          audioTrack: s.audioTrack,
          postProcess: s.postProcess,
          referenceBoard: s.referenceBoard,
          study: s.study,
          sceneNotes: s.sceneNotes,
          undoStack: s.undoStack,
          redoStack: s.redoStack
        }
      : sc
  );
}
