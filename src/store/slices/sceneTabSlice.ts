import { releaseActiveHistory, trimGlobalHistory } from '../historyBudget';
import { readSymmetry } from '../../utils/symmetry';
import { buildWarmupLayers } from '../../utils/warmupGenerator';
import { DEFAULT_POST_PROCESS } from '../../utils/postProcessUtils';
import type { HarmonyGet, HarmonySet, HarmonyState, SceneTab } from '../types';
import {
  DEFAULT_SWATCHES,
  createDefaultLayers,
  resetTransientEditorState,
  syncActiveTabInList
} from '../storeHelpers';

export const createSceneTabSlice = (set: HarmonySet, get: HarmonyGet) => ({
  createNewScene: (name, width, height, fps, totalFrames = 60, infiniteCanvas=false, dpi=96) =>
    set((s) => {
      const id = `scene-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const newLayers = createDefaultLayers();
      const w = Math.max(64, Math.min(10240, Math.round(width)));
      const h = Math.max(64, Math.min(10240, Math.round(height)));
      const f = Math.max(1, Math.min(120, Math.round(fps)));
      const total = Math.max(1, Math.min(1000, Math.round(totalFrames || 60)));
      const sceneName = name.trim() || `Cena_${s.openScenes.length + 1}`;
      const synced = syncActiveTabInList(s);

      const newTab: SceneTab = {
        id,
        name: sceneName,
        path: null,
        isDirty: false,
        infiniteCanvas,
        dpi:Math.max(1,Math.min(2400,Math.round(dpi)||96)),
        layerPaper:true,
        width: w,
        height: h,
        fps: f,
        totalFrames: total,
        playStart: 1,
        playEnd: total,
        currentFrame: 1,
        layers: [], // Active layers live in the store until the tab is parked.
        activeLayerId: newLayers[0].id,
        selectedLayerIds: [newLayers[0].id],
        swatches: DEFAULT_SWATCHES,
        activeSwatchId: 'sw-black',
        timelineMarkers: {},
        audioTrack: null,
        postProcess: { ...DEFAULT_POST_PROCESS },
        referenceBoard: { items: [], groups: [], grayscale: false },
        study: undefined,
        sceneNotes: { notes: '', checklist: [] },
        undoStack: [],
        redoStack: []
      };

      return {
        openScenes: trimGlobalHistory([...synced, newTab], id),
        activeSceneId: id,
        projectName: sceneName,
        projectPath: null,
        isDirty: false,
        symmetrySettings:readSymmetry(), symmetryMode:'none',infiniteCanvas,
        canvasWidth: w,
        canvasHeight: h,
        fps: f,
        currentFrame: 1,
        playStart: 1,
        playEnd: total,
        totalFrames: total,
        timelineMarkers: {},
        audioTrack: null,
        referenceBoard: newTab.referenceBoard,
        study: newTab.study,
        sceneNotes: newTab.sceneNotes,
        swatches: DEFAULT_SWATCHES,
        activeSwatchId: 'sw-black',
        activeColor: '#141414',
        layers: newLayers,
        activeLayerId: newLayers[0].id,
        selectedLayerIds: [newLayers[0].id],
        undoStack: [],
        redoStack: [],
        zoom: 0.55,
        panX: 0,
        panY: 0,
        rotation: 0,
        flipX: false,
        postProcess: { ...DEFAULT_POST_PROCESS },
        ...resetTransientEditorState(newLayers, s.bucketReference),
        showWelcome: false
      };
    }),
  createWarmupScene: () =>
    set((s) => {
      const id = `scene-warmup-${Date.now()}`;
      const warmupLayers = [...buildWarmupLayers(), ...createDefaultLayers()];
      const synced = syncActiveTabInList(s);
      const newTab: SceneTab = {
        id,
        name: 'Aquecimento',
        layerPaper: true,
        path: null,
        isDirty: false,
        width: 1920,
        height: 1080,
        fps: 24,
        totalFrames: 5,
        playStart: 1,
        playEnd: 5,
        currentFrame: 1,
        layers: [], // Active layers live in the store until the tab is parked.
        activeLayerId: warmupLayers[0].id,
        selectedLayerIds: [warmupLayers[0].id],
        swatches: DEFAULT_SWATCHES,
        activeSwatchId: 'sw-black',
        timelineMarkers: {},
        audioTrack: null,
        postProcess: { ...DEFAULT_POST_PROCESS },
        referenceBoard: { items: [], groups: [], grayscale: false },
        study: undefined,
        sceneNotes: { notes: '', checklist: [] },
        undoStack: [],
        redoStack: []
      };
      return {
        openScenes: trimGlobalHistory([...synced, newTab], id),
        activeSceneId: id,
        projectName: 'Aquecimento',
        projectPath: null,
        isDirty: false,
        symmetrySettings:readSymmetry(), symmetryMode:'none',infiniteCanvas:false,
        canvasWidth: 1920,
        canvasHeight: 1080,
        fps: 24,
        currentFrame: 1,
        playStart: 1,
        playEnd: 5,
        totalFrames: 5,
        isPlaying: false,
        timelineMarkers: {},
        audioTrack: null,
        referenceBoard: newTab.referenceBoard,
        study: newTab.study,
        sceneNotes: newTab.sceneNotes,
        activeTool: 'brush',
        swatches: DEFAULT_SWATCHES,
        activeSwatchId: 'sw-black',
        layers: warmupLayers,
        activeLayerId: warmupLayers[0].id,
        selectedLayerIds: [warmupLayers[0].id],
        undoStack: [],
        redoStack: [],
        timelapseCount: 0,
        zoom: 0.55,
        panX: 0,
        panY: 0,
        rotation: 0,
        flipX: false,
        cameraViewMode: false,
        postProcess: { ...DEFAULT_POST_PROCESS },
        hsvPreview: null,
        levelsPreview: null,
        blurPreview: null,
        showWelcome: false
      };
    }),
  switchSceneTab: (id) =>
    set((s) => {
      if (id === s.activeSceneId) return s;
      const synced = syncActiveTabInList(s);
      const target = synced.find((sc) => sc.id === id);
      if (!target) return s;
      return {
        openScenes: trimGlobalHistory(releaseActiveHistory(synced, target.id), target.id),
        activeSceneId: target.id,
        projectName: target.name,
        projectPath: target.path,
        isDirty: target.isDirty,
        symmetrySettings:readSymmetry(target.symmetrySettings), symmetryMode:target.symmetryMode??'none',infiniteCanvas:!!target.infiniteCanvas,
        canvasWidth: target.width,
        canvasHeight: target.height,
        fps: target.fps,
        totalFrames: target.totalFrames,
        playStart: target.playStart,
        playEnd: target.playEnd,
        currentFrame: target.currentFrame,
        layers: target.layers,
        activeLayerId: target.activeLayerId,
        selectedLayerIds: target.selectedLayerIds,
        swatches: target.swatches,
        activeSwatchId: target.activeSwatchId,
        timelineMarkers: target.timelineMarkers || {},
        audioTrack: target.audioTrack || null,
        postProcess: target.postProcess ? { ...target.postProcess } : { ...DEFAULT_POST_PROCESS },
        referenceBoard: target.referenceBoard || { items: [], groups: [], grayscale: false },
        study: target.study,
        sceneNotes: target.sceneNotes || { notes: '', checklist: [] },
        ...resetTransientEditorState(target.layers, s.bucketReference),
        undoStack: target.undoStack || [],
        redoStack: target.redoStack || []
      };
    }),
  closeSceneTab: (id) =>
    set((s) => {
      const synced = syncActiveTabInList(s);
      const closing = synced.find((sc) => sc.id === id);
      const remaining = synced.filter((sc) => sc.id !== id);
      // Revoke closed tab's audio objectUrl if no other tab shares it
      if (closing?.audioTrack?.objectUrl) {
        const stillUsed = remaining.some((sc) => sc.audioTrack?.objectUrl === closing.audioTrack?.objectUrl);
        if (!stillUsed) {
          try {
            URL.revokeObjectURL(closing.audioTrack.objectUrl);
          } catch {
            // ignore
          }
        }
      }
      if (remaining.length === 0) {
        return {
          infiniteCanvas:false,
          openScenes: [],
          activeSceneId: '',
          projectPath: null,
          layers: [],
          isDirty: false,
          audioTrack: null,
          timelineMarkers: {},
          referenceBoard: { items: [], groups: [], grayscale: false },
          study: undefined,
          sceneNotes: { notes: '', checklist: [] },
          undoStack: [],
          redoStack: [],
          ...resetTransientEditorState([], s.bucketReference),
          showWelcome: true
        };
      }
      if (id !== s.activeSceneId) {
        return { openScenes: trimGlobalHistory(releaseActiveHistory(remaining, s.activeSceneId), s.activeSceneId) };
      }
      const next = remaining[remaining.length - 1];
      return {
        openScenes: trimGlobalHistory(releaseActiveHistory(remaining, next.id), next.id),
        activeSceneId: next.id,
        projectName: next.name,
        projectPath: next.path,
        isDirty: next.isDirty,
        symmetrySettings:readSymmetry(next.symmetrySettings), symmetryMode:next.symmetryMode??'none',infiniteCanvas:!!next.infiniteCanvas,
        canvasWidth: next.width,
        canvasHeight: next.height,
        fps: next.fps,
        totalFrames: next.totalFrames,
        playStart: next.playStart,
        playEnd: next.playEnd,
        currentFrame: next.currentFrame,
        layers: next.layers,
        activeLayerId: next.activeLayerId,
        selectedLayerIds: next.selectedLayerIds,
        swatches: next.swatches,
        activeSwatchId: next.activeSwatchId,
        timelineMarkers: next.timelineMarkers || {},
        audioTrack: next.audioTrack || null,
        postProcess: next.postProcess ? { ...next.postProcess } : { ...DEFAULT_POST_PROCESS },
        referenceBoard: next.referenceBoard || { items: [], groups: [], grayscale: false },
        study: next.study,
        sceneNotes: next.sceneNotes || { notes: '', checklist: [] },
        ...resetTransientEditorState(next.layers, s.bucketReference),
        undoStack: next.undoStack || [],
        redoStack: next.redoStack || []
      };
    }),
  addBlankSceneTab: () => {
    const s = get();
    s.createNewScene(`Cena_${s.openScenes.length + 1}`, s.canvasWidth, s.canvasHeight, s.fps);
  },
} satisfies Partial<HarmonyState>);
