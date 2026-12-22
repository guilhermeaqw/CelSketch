import { isLayerEffectivelyVisible } from '../../utils/layerResolver';
import { moveHistory, pushHistory, releaseActiveHistory, trimGlobalHistory } from '../historyBudget';
import { readSymmetry } from '../../utils/symmetry';
import { projectData } from '../projectData';
import { migratePaper } from '../migratePaper';
import { DEFAULT_POST_PROCESS } from '../../utils/postProcessUtils';
import { normalizeSceneNotes } from '../../utils/notesUtils';
import type { HarmonyGet, HarmonySet, HarmonyState, SceneTab } from '../types';
import {
  DEFAULT_SWATCHES,
  makeSnapshot,
  resetTransientEditorState,
  sanitizeBucketReference,
  syncActiveTabInList
} from '../storeHelpers';

function stepHistory(s: HarmonyState, undo: boolean): Partial<HarmonyState> {
  const stack = undo ? s.undoStack : s.redoStack;
  if (!stack.length) return s;
  const prev = stack[stack.length - 1];
  const current = makeSnapshot(s);
  const restore = prev.selection && (prev.selection.polys !== s.activeSelectionPolys || prev.selection.inverted !== s.activeSelectionInverted) ? {
    activeSelectionPolys:prev.selection.polys,
    activeSelectionPoly:prev.selection.polys?.[0] ?? null,
    activeSelectionInverted:prev.selection.inverted,
    selectionRevision:(s.selectionRevision ?? 0)+1
  } : {};
  if (prev.selectionOnly) {
    const {kept,opposite} = moveHistory(stack,undo ? s.redoStack : s.undoStack,{...current,selectionOnly:true});
    return { ...restore, undoStack:undo ? kept : opposite, redoStack:undo ? opposite : kept };
  }
  const layerIds = new Set(prev.layers.map((l) => l.id));
  const fallbackActive = prev.layers.find((l) => l.type !== 'folder')?.id || prev.layers[0]?.id || '';
  const validActive =
    (prev.activeLayerId && layerIds.has(prev.activeLayerId) ? prev.activeLayerId : null) ||
    (layerIds.has(s.activeLayerId) ? s.activeLayerId : fallbackActive);
  // Never carry a selection across history steps. Legacy snapshots only stored the active layer.
  const validSelected = prev.selectedLayerIds?.filter(id => layerIds.has(id)) ?? [];
  const nextW = prev.canvasWidth ?? s.canvasWidth;
  const nextH = prev.canvasHeight ?? s.canvasHeight;
  const dimsChanged = nextW !== s.canvasWidth || nextH !== s.canvasHeight;
  const nextTotal = prev.totalFrames ?? s.totalFrames;
  const { kept, opposite } = moveHistory(stack, undo ? s.redoStack : s.undoStack, current);
  return {
    undoStack: undo ? kept : opposite,
    redoStack: undo ? opposite : kept,
    postProcess: prev.postProcess ?? s.postProcess,
    study: prev.study,
    layers: prev.layers,
    activeLayerId: validActive,
    selectedLayerIds: validSelected.includes(validActive) ? validSelected : validActive ? [validActive] : [],
    canvasWidth: nextW,
    canvasHeight: nextH,
    totalFrames: nextTotal,
    playStart: Math.min(nextTotal, prev.playStart ?? s.playStart),
    playEnd: Math.min(nextTotal, prev.playEnd ?? s.playEnd),
    currentFrame: Math.min(nextTotal, s.currentFrame),
    bucketReference: sanitizeBucketReference(prev.layers, s.bucketReference),
    ...restore,
    ...(dimsChanged && !prev.selection
      ? { activeSelectionPoly: null, activeSelectionPolys: null, activeSelectionInverted: false }
      : {}),
    isDirty: true
  };
}

// The timeline previews immutable snapshots. Publish one change only after confirmation.
export function resumeHistory(s:HarmonyState, source:HarmonyState, index:number):Partial<HarmonyState> {
  const now=s.undoStack.length;
  if (!Number.isInteger(index) || index<0 || index===now || index>now+s.redoStack.length ||
      s.activeSceneId!==source.activeSceneId || s.layers!==source.layers || s.currentFrame!==source.currentFrame ||
      s.undoStack!==source.undoStack || s.redoStack!==source.redoStack || s.postProcess!==source.postProcess ||
      s.study!==source.study || s.canvasWidth!==source.canvasWidth || s.canvasHeight!==source.canvasHeight) return s;
  const target=index<now ? s.undoStack[index] : s.redoStack[now+s.redoStack.length-index];
  const restored=stepHistory({...s,undoStack:[{...target,selectionOnly:false}],redoStack:[]},true);
  let past=s.undoStack.slice(0,index);
  if(index>now) {
    past=pushHistory(past,makeSnapshot(s));
    for(let i=1;i<index-now;i++) past=pushHistory(past,s.redoStack[s.redoStack.length-i]);
  }
  return {...restored,undoStack:past,redoStack:[],isDirty:true};
}

export const createProjectSlice = (set: HarmonySet, get: HarmonyGet) => ({
  commitStudy: (sceneId, study) =>
    set((s) => {
      if (s.activeSceneId !== sceneId || s.study === study) return s;
      return {
        study,
        undoStack: pushHistory(s.undoStack, makeSnapshot(s)),
        redoStack: [],
        isDirty: true
      };
    }),

  undo: () => set(s => stepHistory(s, true)),
  redo: () => set(s => stepHistory(s, false)),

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

  exportProjectData: () => projectData(get()),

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
            openScenes: trimGlobalHistory(releaseActiveHistory(synced, existing.id), existing.id),
            activeSceneId: existing.id,
            projectName: existing.name,
            projectPath: existing.path,
            isDirty: existing.isDirty,
            symmetrySettings:readSymmetry(existing.symmetrySettings), symmetryMode:existing.symmetryMode??'none',infiniteCanvas:!!existing.infiniteCanvas,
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
      const loadedLayers = migratePaper(data);
      const loadedSwatches = data.swatches?.length ? data.swatches : DEFAULT_SWATCHES;
      const total = Math.max(1, Math.min(1000, data.totalFrames || 60));
      const pStart = Math.max(1, Math.min(total, data.playStart ?? 1));
      const pEnd = Math.max(pStart, Math.min(total, data.playEnd ?? total));
      const markers = data.timelineMarkers || {};
      const first = loadedLayers.find(l => l.type !== 'folder') ?? loadedLayers[0];
      // A post layer is not a paint target. Prepare the editable band on load.
      const firstActive = (first.postProcess && loadedLayers.find(l =>
        l.type === 'drawing' && !l.adjustment && !l.locked && isLayerEffectivelyVisible(l, loadedLayers))?.id) || first.id;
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
        symmetrySettings:readSymmetry(data.symmetrySettings), symmetryMode:data.symmetryMode==='vertical'?'vertical':'none',infiniteCanvas:data.infiniteCanvas===true,
        dpi:Math.max(1,Math.min(2400,Math.round(data.dpi??96)||96)),
        layerPaper: true,
        width: data.width || 1920,
        height: data.height || 1080,
        fps: data.fps || 24,
        totalFrames: total,
        playStart: pStart,
        playEnd: pEnd,
        currentFrame: pStart,
        layers: [], // Active layers live in the store until the tab is parked.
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
        openScenes: trimGlobalHistory([...synced, newTab], id),
        activeSceneId: id,
        projectName: newTab.name,
        projectPath: filePath,
        isDirty: false,
        symmetrySettings:readSymmetry(newTab.symmetrySettings), symmetryMode:newTab.symmetryMode??'none',infiniteCanvas:!!newTab.infiniteCanvas,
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
} satisfies Partial<HarmonyState>);
