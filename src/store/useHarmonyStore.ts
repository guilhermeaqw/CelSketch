import { playbackSlice } from './slices/playbackSlice';
import { pushHistory } from './historyBudget';
import { shiftArtwork } from './expandCanvas';
import { createToolSlice, switchBrushMode } from './slices/toolSlice';
import { resolveGraphics } from '../utils/graphicsProfiles';
import { useProfileFilters } from '../utils/graphicsPreference';
import { create } from 'zustand';
import { DEFAULT_POST_PROCESS } from '../utils/postProcessUtils';
import { getDefaultShortcuts, saveCustomShortcuts, type ShortcutMap } from '../utils/shortcuts';
import type { AudioTrackData, HarmonyState, ImportedLayerSpec, SceneTab } from './types';
import { PREF_KEYS, USER_PREFS_KEY, makeSnapshot, resolveEffectiveStrokes } from './storeHelpers';
import { createLayerSlice } from './slices/layerSlice';
import { createCelAndStrokeSlice } from './slices/celAndStrokeSlice';
import { createProjectSlice } from './slices/projectSlice';
import { createSceneTabSlice } from './slices/sceneTabSlice';
import { createLayerFilterSlice } from './slices/layerFilterSlice';
import { createInitialEditorState } from './initialEditorState';

export type { AudioTrackData, HarmonyState, ImportedLayerSpec, SceneTab };
export { resolveEffectiveStrokes };

export function switchBrush(smudge: boolean) {
  switchBrushMode(useHarmonyStore, smudge);
}

export const useHarmonyStore = create<HarmonyState>((set, get) => ({
  ...createInitialEditorState(set),

  ...createToolSlice(set, get),
  toggleReferenceWindow: () => set((s) => ({ referenceWindowOpen: !s.referenceWindowOpen })),
  setReferenceBoard: (referenceBoard, markDirty = true) =>
    set((s) => ({
      referenceBoard,
      ...(markDirty ? { isDirty: true } : {}),
      openScenes: s.openScenes.map((sc) =>
        sc.id === s.activeSceneId ? { ...sc, referenceBoard, ...(markDirty ? { isDirty: true } : {}) } : sc
      )
    })),
  toggleNotesPanel: () => set((s) => ({ notesPanelOpen: !s.notesPanelOpen })),
  setSceneNotes: (sceneNotes, markDirty = true) =>
    set((s) => ({
      sceneNotes,
      ...(markDirty ? { isDirty: true } : {}),
      openScenes: s.openScenes.map((sc) =>
        sc.id === s.activeSceneId ? { ...sc, sceneNotes, ...(markDirty ? { isDirty: true } : {}) } : sc
      )
    })),

  setZoom: (zoom) =>
    set((s) => ({
      zoom: Number.isFinite(zoom) ? (s.infiniteCanvas ? (zoom > 0 ? zoom : s.zoom) : Math.max(0.01, Math.min(8, zoom))) : s.zoom
    })),
  setShowWelcome: (showWelcome) =>
    set((s) => ({ showWelcome, isPlaying: showWelcome ? false : s.isPlaying })),
  setNewProjectModalOpen: (newProjectModalOpen) => set({ newProjectModalOpen }),
  setSettingsModalOpen: (settingsModalOpen) => set({ settingsModalOpen }),
  setShowBrushSizeHud: (showBrushSizeHud) => set({ showBrushSizeHud }),
  setCustomShortcut: (actionId, combo) =>
    set((s) => {
      const next: ShortcutMap = { ...s.customShortcuts, [actionId]: combo };
      saveCustomShortcuts(next);
      return { customShortcuts: next };
    }),
  resetCustomShortcuts: () => {
    const defaults = getDefaultShortcuts();
    saveCustomShortcuts(defaults);
    set({ customShortcuts: defaults });
  },
  ...createSceneTabSlice(set, get),
  setPan: (panX, panY) =>
    set((s) => ({
      panX: Number.isFinite(panX) ? s.infiniteCanvas ? panX : Math.max(-20000, Math.min(20000, panX)) : s.panX,
      panY: Number.isFinite(panY) ? s.infiniteCanvas ? panY : Math.max(-20000, Math.min(20000, panY)) : s.panY
    })),
  setRotation: (rotation) =>
    set((s) => ({
      rotation: Number.isFinite(rotation) ? ((rotation % 360) + 360) % 360 : s.rotation
    })),
  resetRotation: () => set({ rotation: 0 }),
  toggleFlipX: () => set((s) => ({ flipX: !s.flipX })),
  toggleGrayscaleMode: () => set((s) => ({ grayscaleMode: !s.grayscaleMode, attentionMode: false })),
  toggleAttentionMode: () => set(s => ({ attentionMode: !s.attentionMode, grayscaleMode: false })),
  setHsvModalOpen: (hsvModalOpen) => set((s) => ({ hsvModalOpen, hsvPreview: hsvModalOpen ? s.hsvPreview : null })),
  setHsvPreview: (hsvPreview) => set({ hsvPreview }),
  setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
  setCropMode: (cropMode) =>
    set((s) => ({ cropMode, cameraViewMode: cropMode ? false : s.cameraViewMode })),
  resizeCanvas: (offsetX, offsetY, newWidth, newHeight) =>
    set((s) => {
      const w = Math.max(64, Math.min(10240, Math.round(newWidth)));
      const h = Math.max(64, Math.min(10240, Math.round(newHeight)));
      const snapshot = makeSnapshot(s);
      const layers=shiftArtwork(s.layers,offsetX,offsetY,(s.canvasWidth-w)/2-offsetX,(s.canvasHeight-h)/2-offsetY);
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        canvasWidth: w,
        canvasHeight: h,
        layers,
        cropMode: false,
        isDirty: true
      };
    }),
  ...createLayerFilterSlice(set),
  setPostProcess: (patch) =>
    set((s) => ({
      postProcess: { ...s.postProcess, ...patch },
      isDirty: true
    })),
  resetPostProcess: () =>
    set({
      postProcess: { ...DEFAULT_POST_PROCESS },
      isDirty: true
    }),
  resetView: () => set({ zoom: 0.55, panX: 0, panY: 0, rotation: 0, flipX: false }),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  setPerspectiveMode: (perspectiveMode) => set({ perspectiveMode }),
  toggleCameraFrame: () => set((s) => ({ showCameraFrame: !s.showCameraFrame })),
  toggleSafeArea: () => set((s) => ({ showSafeArea: !s.showSafeArea })),
  toggleCameraViewMode: () => set((s) => ({ cameraViewMode: !s.cameraViewMode })),
  setCameraViewMode: (cameraViewMode) => set({ cameraViewMode }),
  toggleCameraGuides: () => set((s) => ({ cameraGuides: !s.cameraGuides })),
  toggleLightTable: () => set((s) => ({ lightTable: !s.lightTable })),
  toggleOnionSkin: () => set((s) => ({ onionSkin: !s.onionSkin })),
  setOnionRange: (onionPrev, onionNext) => set({ onionPrev, onionNext }),
  setCenterTab: (centerTab) => set({ centerTab }),
  setRightTab: (rightTab) => set({ rightTab }),

  ...playbackSlice(set),

  setActiveSwatch: (activeSwatchId) =>
    set((s) => {
      const sw = s.swatches.find((item) => item.id === activeSwatchId);
      return {
        activeSwatchId,
        activeColor: sw ? sw.hex : s.activeColor
      };
    }),
  addSwatch: (name, hex) =>
    set((s) => {
      const id = `sw-${Date.now()}`;
      return {
        swatches: [...s.swatches, { id, name, hex, alpha: 1 }],
        activeSwatchId: id,
        activeColor: hex,
        isDirty: true
      };
    }),
  updateSwatch: (id, hex, name) =>
    set((s) => ({
      activeColor: hex,
      swatches: s.swatches.map((sw) =>
        sw.id === id ? { ...sw, hex, name: name ?? sw.name } : sw
      ),
      isDirty: true
    })),
  deleteSwatch: (id) =>
    set((s) => {
      if (s.swatches.length <= 1) return s;
      const remaining = s.swatches.filter((sw) => sw.id !== id);
      return {
        swatches: remaining,
        activeSwatchId: s.activeSwatchId === id ? remaining[0].id : s.activeSwatchId,
        isDirty: true
      };
    }),

  ...createLayerSlice(set, get),
  ...createCelAndStrokeSlice(set, get),
  ...createProjectSlice(set, get)
}));

useProfileFilters(() => {
  const { performanceMode, customGraphics } = useHarmonyStore.getState();
  return resolveGraphics(performanceMode, customGraphics).filters;
});

let prefsSaveTimer: number | null = null;
let lastElectronDirty = false;
// Keep remote artwork reachable across tab switches without leaking an
// infinite view's coordinates into a conventional document.
const tabViews = new Map<string, Pick<HarmonyState,'zoom'|'panX'|'panY'|'rotation'|'flipX'>>();
useHarmonyStore.subscribe((s, prev) => {
  if (s.activeSceneId === prev.activeSceneId) return;
  const open = new Set(s.openScenes.map(scene=>scene.id));
  for (const id of tabViews.keys()) if (!open.has(id)) tabViews.delete(id);
  if (prev.activeSceneId && open.has(prev.activeSceneId)) {
    const {zoom,panX,panY,rotation,flipX}=prev;
    tabViews.set(prev.activeSceneId,{zoom,panX,panY,rotation,flipX});
  }
  if (s.activeSceneId && (s.infiniteCanvas || prev.infiniteCanvas)) {
    useHarmonyStore.setState(tabViews.get(s.activeSceneId) ?? {zoom:.55,panX:0,panY:0,rotation:0,flipX:false});
  }
});

useHarmonyStore.subscribe((s, prev) => {
  // Keep Electron main process informed whether ANY open scene has unsaved edits (even while viewing Home screen!)
  const anyDirty =
    s.isDirty || s.openScenes.some((sc) => sc.id !== s.activeSceneId && sc.isDirty);
  if (anyDirty !== lastElectronDirty) {
    lastElectronDirty = anyDirty;
    window.harmonyAPI?.setDirty?.(anyDirty);
  }

  let prefChanged = false;
  for (const key of PREF_KEYS) {
    if (s[key] !== prev[key]) {
      prefChanged = true;
      break;
    }
  }
  if (!prefChanged) return;

  if (prefsSaveTimer !== null) window.clearTimeout(prefsSaveTimer);
  prefsSaveTimer = window.setTimeout(flushPreferences, 250);
});

function flushPreferences() {
  if (prefsSaveTimer === null) return;
  window.clearTimeout(prefsSaveTimer);
  prefsSaveTimer = null;
  try {
    const cur = useHarmonyStore.getState();
    const prefs: Record<string, unknown> = { smartFillPrefsV2: true };
    for (const key of PREF_KEYS) prefs[key] = cur[key];
    localStorage.setItem(USER_PREFS_KEY, JSON.stringify(prefs));
  } catch (error) {
    console.warn('Unable to save preferences', error);
  }
}
if (typeof window !== 'undefined') window.addEventListener?.('pagehide', flushPreferences);
