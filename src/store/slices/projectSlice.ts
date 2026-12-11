import { DEFAULT_POST_PROCESS } from '../../utils/postProcessUtils';
import { normalizeSceneNotes } from '../../utils/notesUtils';
import type { HarmonyGet, HarmonySet, HarmonyState, SceneTab } from '../types';
import {
  DEFAULT_SWATCHES,
  createDefaultLayers,
  makeSnapshot,
  resetTransientEditorState,
  sanitizeBucketReference,
  syncActiveTabInList
} from '../storeHelpers';

export const createProjectSlice = (set: HarmonySet, get: HarmonyGet): Partial<HarmonyState> => ({
  undo: () =>
    set((s) => {
      if (s.undoStack.length === 0) return s;
      const prev = s.undoStack[s.undoStack.length - 1];
      const layerIds = new Set(prev.layers.map((l) => l.id));
      const fallbackActive = prev.layers.find((l) => l.type !== 'folder')?.id || prev.layers[0]?.id || '';
      const validActive =
        (prev.activeLayerId && layerIds.has(prev.activeLayerId) ? prev.activeLayerId : null) ||
        (layerIds.has(s.activeLayerId) ? s.activeLayerId : fallbackActive);
      const validSelected = s.selectedLayerIds.filter((id) => layerIds.has(id));
      const nextW = prev.canvasWidth ?? s.canvasWidth;
      const nextH = prev.canvasHeight ?? s.canvasHeight;
      const dimsChanged = nextW !== s.canvasWidth || nextH !== s.canvasHeight;
      const nextTotal = prev.totalFrames ?? s.totalFrames;
      return {
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack, makeSnapshot(s)],
        layers: prev.layers,
        activeLayerId: validActive,
        selectedLayerIds: validSelected.length > 0 ? validSelected : validActive ? [validActive] : [],
        canvasWidth: nextW,
        canvasHeight: nextH,
        totalFrames: nextTotal,
        playStart: Math.min(nextTotal, prev.playStart ?? s.playStart),
        playEnd: Math.min(nextTotal, prev.playEnd ?? s.playEnd),
        currentFrame: Math.min(nextTotal, s.currentFrame),
        bucketReference: sanitizeBucketReference(prev.layers, s.bucketReference),
        ...(dimsChanged
          ? { activeSelectionPoly: null, activeSelectionPolys: null, activeSelectionInverted: false }
          : {}),
        isDirty: true
      };
    }),

  redo: () =>
    set((s) => {
      if (s.redoStack.length === 0) return s;
      const next = s.redoStack[s.redoStack.length - 1];
      const layerIds = new Set(next.layers.map((l) => l.id));
      const fallbackActive = next.layers.find((l) => l.type !== 'folder')?.id || next.layers[0]?.id || '';
      const validActive =
        (next.activeLayerId && layerIds.has(next.activeLayerId) ? next.activeLayerId : null) ||
        (layerIds.has(s.activeLayerId) ? s.activeLayerId : fallbackActive);
      const validSelected = s.selectedLayerIds.filter((id) => layerIds.has(id));
      const nextW = next.canvasWidth ?? s.canvasWidth;
      const nextH = next.canvasHeight ?? s.canvasHeight;
      const dimsChanged = nextW !== s.canvasWidth || nextH !== s.canvasHeight;
      const nextTotal = next.totalFrames ?? s.totalFrames;
      return {
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack, makeSnapshot(s)],
        layers: next.layers,
        activeLayerId: validActive,
        selectedLayerIds: validSelected.length > 0 ? validSelected : validActive ? [validActive] : [],
        canvasWidth: nextW,
        canvasHeight: nextH,
        totalFrames: nextTotal,
        playStart: Math.min(nextTotal, next.playStart ?? s.playStart),
        playEnd: Math.min(nextTotal, next.playEnd ?? s.playEnd),
        currentFrame: Math.min(nextTotal, s.currentFrame),
        bucketReference: sanitizeBucketReference(next.layers, s.bucketReference),
        ...(dimsChanged
          ? { activeSelectionPoly: null, activeSelectionPolys: null, activeSelectionInverted: false }
          : {}),
        isDirty: true
      };
    }),

  setProjectMeta: (projectName, projectPath) =>
    set((s) => ({
      projectName,
      projectPath,
      isDirty: false,
      openScenes: s.openScenes.map((sc) =>
        sc.id === s.activeSceneId ? { ...sc, name: projectName, path: projectPath, isDirty: false } : sc
      )
    })),

  markSceneSaved: (sceneId, projectName, projectPath, shouldClearDirty = true) =>
    set((s) => {
      const isCurrent = s.activeSceneId === sceneId;
      return {
        ...(isCurrent
          ? {
              projectName,
              projectPath,
              ...(shouldClearDirty ? { isDirty: false } : {})
            }
          : {}),
        openScenes: s.openScenes.map((sc) =>
          sc.id === sceneId
            ? { ...sc, name: projectName, path: projectPath, ...(shouldClearDirty ? { isDirty: false } : {}) }
            : sc
        )
      };
    }),

  attachLoadedAudio: (sceneId, track) =>
    set((s) => {
      const targetTab = s.openScenes.find((sc) => sc.id === sceneId);
      if (!targetTab) {
        try {
          URL.revokeObjectURL(track.objectUrl);
        } catch {
          // ignore
        }
        return s;
      }
      const prevUrl = targetTab.audioTrack?.objectUrl;
      if (prevUrl && prevUrl !== track.objectUrl) {
        const shared = s.openScenes.some((sc) => sc.id !== sceneId && sc.audioTrack?.objectUrl === prevUrl);
        if (!shared) {
          try {
            URL.revokeObjectURL(prevUrl);
          } catch {
            // ignore
          }
        }
      }
      const isCurrent = s.activeSceneId === sceneId;
      return {
        ...(isCurrent ? { audioTrack: track } : {}),
        openScenes: s.openScenes.map((sc) => (sc.id === sceneId ? { ...sc, audioTrack: track } : sc))
      };
    }),
  setAutoSaveEnabled: (autoSaveEnabled) => set({ autoSaveEnabled }),
  setAutoSaveIntervalSec: (sec) => set({ autoSaveIntervalSec: Math.max(5, Math.min(3600, Math.round(sec))) }),
  setLastAutoSaveTime: (lastAutoSaveTime) => set({ lastAutoSaveTime }),

  exportProjectData: () => {
    const s = get();
    return {
      version: '27.2.0',
      name: s.projectName,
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
    };
  },

  loadProjectData: (data, filePath) => {
    let result = { sceneId: '', wasAlreadyOpen: false };
    set((s) => {
      const synced = syncActiveTabInList(s);
      // If already open in a tab, sync current tab FIRST and switch cleanly!
      if (filePath) {
        const existing = synced.find((sc) => sc.path === filePath);
        if (existing) {
          result = { sceneId: existing.id, wasAlreadyOpen: true };
          return {
            openScenes: synced,
            activeSceneId: existing.id,
            projectName: existing.name,
            projectPath: existing.path,
            isDirty: existing.isDirty,
            canvasWidth: existing.width,
            canvasHeight: existing.height,
            fps: existing.fps,
            totalFrames: existing.totalFrames,
            playStart: existing.playStart,
            playEnd: existing.playEnd,
            currentFrame: existing.currentFrame,
            layers: existing.layers,
            activeLayerId: existing.activeLayerId,
            selectedLayerIds: existing.selectedLayerIds,
            swatches: existing.swatches,
            activeSwatchId: existing.activeSwatchId,
            timelineMarkers: existing.timelineMarkers || {},
            audioTrack: existing.audioTrack || null,
            postProcess: existing.postProcess ? { ...existing.postProcess } : { ...DEFAULT_POST_PROCESS },
            referenceBoard: existing.referenceBoard || { items: [], groups: [], grayscale: false },
            study: existing.study,
            sceneNotes: existing.sceneNotes || { notes: '', checklist: [] },
            undoStack: existing.undoStack || [],
            redoStack: existing.redoStack || [],
            ...resetTransientEditorState(existing.layers, s.bucketReference),
            showWelcome: false
          };
        }
      }

      const id = `scene-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      result = { sceneId: id, wasAlreadyOpen: false };
      const loadedLayers = data.layers?.length ? data.layers : createDefaultLayers();
      const loadedSwatches = data.swatches?.length ? data.swatches : DEFAULT_SWATCHES;
      const total = Math.max(1, Math.min(1000, data.totalFrames || 60));
      const pStart = Math.max(1, Math.min(total, data.playStart ?? 1));
      const pEnd = Math.max(pStart, Math.min(total, data.playEnd ?? total));
      const markers = data.timelineMarkers || {};
      const firstActive = loadedLayers.find((l) => l.type !== 'folder')?.id || loadedLayers[0].id;
      const loadedRefBoard =
        data.referenceBoard && Array.isArray(data.referenceBoard.items)
          ? {
              items: data.referenceBoard.items,
              groups: Array.isArray(data.referenceBoard.groups) ? data.referenceBoard.groups : [],
              grayscale: Boolean(data.referenceBoard.grayscale)
            }
          : { items: [], groups: [], grayscale: false };
      const loadedNotes =
        data.sceneNotes && typeof data.sceneNotes === 'object'
          ? normalizeSceneNotes(data.sceneNotes)
          : normalizeSceneNotes(null);

      const newTab: SceneTab = {
        id,
        name: data.name || 'Loaded_Scene',
        path: filePath,
        isDirty: false,
        width: data.width || 1920,
        height: data.height || 1080,
        fps: data.fps || 24,
        totalFrames: total,
        playStart: pStart,
        playEnd: pEnd,
        currentFrame: pStart,
        layers: loadedLayers,
        activeLayerId: firstActive,
        selectedLayerIds: [firstActive],
        swatches: loadedSwatches,
        activeSwatchId: loadedSwatches[0].id,
        timelineMarkers: markers,
        audioTrack: null,
        postProcess: data.postProcess ? { ...DEFAULT_POST_PROCESS, ...data.postProcess } : { ...DEFAULT_POST_PROCESS },
        referenceBoard: loadedRefBoard,
        study: data.study,
        sceneNotes: loadedNotes,
        undoStack: [],
        redoStack: []
      };

      return {
        openScenes: [...synced, newTab],
        activeSceneId: id,
        projectName: newTab.name,
        projectPath: filePath,
        isDirty: false,
        canvasWidth: newTab.width,
        canvasHeight: newTab.height,
        fps: newTab.fps,
        totalFrames: total,
        playStart: pStart,
        playEnd: pEnd,
        currentFrame: pStart,
        timelineMarkers: markers,
        audioTrack: null,
        postProcess: data.postProcess ? { ...DEFAULT_POST_PROCESS, ...data.postProcess } : { ...DEFAULT_POST_PROCESS },
        referenceBoard: loadedRefBoard,
        study: data.study,
        sceneNotes: loadedNotes,
        swatches: loadedSwatches,
        activeSwatchId: loadedSwatches[0].id,
        layers: loadedLayers,
        activeLayerId: firstActive,
        selectedLayerIds: [firstActive],
        undoStack: [],
        redoStack: [],
        ...resetTransientEditorState(loadedLayers, s.bucketReference),
        showWelcome: false
      };
    });
    return result;
  },

  newProject: () => {
    const s = get();
    s.createNewScene(`Cena_${s.openScenes.length + 1}`, 1920, 1080, 24);
  }
});
