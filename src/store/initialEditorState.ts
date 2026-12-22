import { readSymmetry } from '../utils/symmetry';
import { resolveGraphics, loadGraphics } from '../utils/graphicsProfiles';
import { getGraphicsPreference } from '../utils/graphicsPreference';
import { DEFAULT_POST_PROCESS } from '../utils/postProcessUtils';
import { loadCustomShortcuts } from '../utils/shortcuts';
import type { HarmonySet, HarmonyState } from './types';
import { DEFAULT_SWATCHES, createDefaultLayers, savedPrefs } from './storeHelpers';

export const createInitialEditorState = (set: HarmonySet) => ({
  openScenes: [],
  activeSceneId: '',

  projectName: 'Untitled_Scene',
  projectPath: null,
  isDirty: false,
  symmetrySettings:readSymmetry(),
  symmetryMode: 'none',
  clipboardStrokes: [],
  audioTrack: null,
  timelineMarkers: {},
  timelineCellWidth: typeof savedPrefs.timelineCellWidth === 'number' ? savedPrefs.timelineCellWidth : 22,
  autoSaveEnabled: typeof savedPrefs.autoSaveEnabled === 'boolean' ? savedPrefs.autoSaveEnabled : true,
  autoSaveIntervalSec: typeof savedPrefs.autoSaveIntervalSec === 'number' ? savedPrefs.autoSaveIntervalSec : 60,
  lastAutoSaveTime: null,
  infiniteCanvas:false,
  canvasWidth: 1920,
  canvasHeight: 1080,
  fps: 24,
  totalFrames: 60,
  playStart: 1,
  playEnd: 60,
  currentFrame: 1,
  isPlaying: false,
  loopPlayback: typeof savedPrefs.loopPlayback === 'boolean' ? savedPrefs.loopPlayback : true,

  activeTool: 'brush',
  lastSelectionTool: savedPrefs.lastSelectionTool || 'lasso',
  lastShapeTool: savedPrefs.lastShapeTool || 'rectangle',
  lastFillTool: savedPrefs.lastFillTool || 'paint',
  activeBrushPreset: savedPrefs.activeBrushPreset || 'sai_pen',
  activeArtLayer: 'LA',
  activeColor: typeof savedPrefs.activeColor === 'string' ? savedPrefs.activeColor : '#141414',
  secondaryColor: typeof savedPrefs.secondaryColor === 'string' ? savedPrefs.secondaryColor : '#ffffff',
  brushSize: typeof savedPrefs.brushSize === 'number' ? savedPrefs.brushSize : 18,
  brushMinSize: typeof savedPrefs.brushMinSize === 'number' ? savedPrefs.brushMinSize : 5,
  usePressure: typeof savedPrefs.usePressure === 'boolean' ? savedPrefs.usePressure : true,
  bucketOpacity: typeof savedPrefs.bucketOpacity === 'number' ? savedPrefs.bucketOpacity : 1,
  brushOpacity: typeof savedPrefs.brushOpacity === 'number' ? savedPrefs.brushOpacity : 1,
  brushSmoothing: typeof savedPrefs.brushSmoothing === 'number' ? savedPrefs.brushSmoothing : 35,
  eraserSize: typeof savedPrefs.eraserSize === 'number' ? savedPrefs.eraserSize : 32,
  eraserMinSize: typeof savedPrefs.eraserMinSize === 'number' ? savedPrefs.eraserMinSize : 10,
  eraserOpacity: typeof savedPrefs.eraserOpacity === 'number' ? savedPrefs.eraserOpacity : 1,
  eraserPreset: savedPrefs.eraserPreset || 'sai_pen',
  textFontFamily: typeof savedPrefs.textFontFamily === 'string' ? savedPrefs.textFontFamily : 'Segoe UI',
  textFontSize: typeof savedPrefs.textFontSize === 'number' ? savedPrefs.textFontSize : 48,
  textBold: typeof savedPrefs.textBold === 'boolean' ? savedPrefs.textBold : false,
  textItalic: typeof savedPrefs.textItalic === 'boolean' ? savedPrefs.textItalic : false,
  activeSelectionPoly: null,
  activeSelectionPolys: null,
  activeSelectionInverted: false,
  invertSelectionTrigger: 0,
  shapeFilled: typeof savedPrefs.shapeFilled === 'boolean' ? savedPrefs.shapeFilled : false,
  polygonSides: typeof savedPrefs.polygonSides === 'number' ? Math.max(3, Math.min(16, savedPrefs.polygonSides)) : 6,
  gradientMode: 'linear',
  gradientToTransparent: true,
  bucketReference:
    savedPrefs.smartFillPrefsV2 &&
    (savedPrefs.bucketReference === 'active' || savedPrefs.bucketReference === 'all')
      ? savedPrefs.bucketReference
      : 'all',
  bucketTolerance: typeof savedPrefs.bucketTolerance === 'number' ? savedPrefs.bucketTolerance : 32,
  wandExpand: typeof savedPrefs.wandExpand === 'number' ? savedPrefs.wandExpand : 0,
  wandCloseGap: typeof savedPrefs.wandCloseGap === 'number' ? savedPrefs.wandCloseGap : 0,
  bucketExpand: typeof savedPrefs.bucketExpand === 'number' ? savedPrefs.bucketExpand : 1,
  bucketCloseGap:
    savedPrefs.smartFillPrefsV2 && typeof savedPrefs.bucketCloseGap === 'number'
      ? savedPrefs.bucketCloseGap
      : typeof savedPrefs.bucketCloseGap === 'number'
        ? Math.max(10, savedPrefs.bucketCloseGap)
        : 10,
  bucketBehind: typeof savedPrefs.bucketBehind === 'boolean' ? savedPrefs.bucketBehind : false,
  encloseMode:
    savedPrefs.encloseMode === 'lasso' || savedPrefs.encloseMode === 'brush'
      ? savedPrefs.encloseMode
      : 'silhouette',
  encloseBridgeLines: typeof savedPrefs.encloseBridgeLines === 'boolean' ? savedPrefs.encloseBridgeLines : true,
  encloseAutoRescueGap: typeof savedPrefs.encloseAutoRescueGap === 'boolean' ? savedPrefs.encloseAutoRescueGap : true,
  autoFillSilhouetteTrigger: 0,
  liquifyMode:
    savedPrefs.liquifyMode === 'expand' ||
    savedPrefs.liquifyMode === 'pinch' ||
    savedPrefs.liquifyMode === 'twirl_cw' ||
    savedPrefs.liquifyMode === 'twirl_ccw'
      ? savedPrefs.liquifyMode
      : 'push',
  liquifySize: typeof savedPrefs.liquifySize === 'number' ? savedPrefs.liquifySize : 90,
  liquifyStrength: typeof savedPrefs.liquifyStrength === 'number' ? savedPrefs.liquifyStrength : 55,
  referenceWindowOpen: false,
  referenceBoard: { items: [], groups: [], grayscale: false },
  notesPanelOpen: false,
  study: undefined,
  sceneNotes: { notes: '', checklist: [] },

  timelapseRecording: false,
  timelapseRootDir: typeof savedPrefs.timelapseRootDir === 'string' ? savedPrefs.timelapseRootDir : null,
  timelapseCount: 0,
  ...loadGraphics(savedPrefs.performanceMode, savedPrefs.customGraphics, getGraphicsPreference()),
  setPerformanceMode: performanceMode => set(s => ({
    performanceMode,
    customGraphics: performanceMode === 'custom' && !s.customGraphics
      ? {...resolveGraphics(s.performanceMode)} : s.customGraphics
  })),
  setCustomGraphics: patch => set(s => s.performanceMode === 'custom'
    ? {customGraphics: {...resolveGraphics('custom', s.customGraphics), ...patch}} : s),

  showWelcome: true,
  zoom: 0.55,
  panX: 0,
  panY: 0,
  rotation: 0,
  flipX: false,
  grayscaleMode: false,
  attentionMode: false,
  hsvModalOpen: false,
  hsvPreview: null,
  levelsModalOpen: false,
  levelsPreview: null,
  blurModalOpen: false,
  blurPreview: null,
  postProcess: { ...DEFAULT_POST_PROCESS },
  settingsModalOpen: false,
  newProjectModalOpen: false,
  showBrushSizeHud: typeof savedPrefs.showBrushSizeHud === 'boolean' ? savedPrefs.showBrushSizeHud : true,
  customShortcuts: loadCustomShortcuts(),
  exportModalOpen: false,
  cropMode: false,
  showGrid: typeof savedPrefs.showGrid === 'boolean' ? savedPrefs.showGrid : false,
  perspectiveMode: 0,
  showCameraFrame: typeof savedPrefs.showCameraFrame === 'boolean' ? savedPrefs.showCameraFrame : false,
  // Session-only opt-in, independent of the legacy camera frame preference.
  showSafeArea: false,
  cameraViewMode: false,
  cameraGuides: true,
  lightTable: typeof savedPrefs.lightTable === 'boolean' ? savedPrefs.lightTable : false,
  onionSkin: typeof savedPrefs.onionSkin === 'boolean' ? savedPrefs.onionSkin : true,
  onionPrev: typeof savedPrefs.onionPrev === 'number' ? savedPrefs.onionPrev : 2,
  onionNext: typeof savedPrefs.onionNext === 'number' ? savedPrefs.onionNext : 2,
  centerTab: 'camera',
  rightTab: 'properties',

  swatches: DEFAULT_SWATCHES,
  activeSwatchId: 'sw-black',
  recentColors: Array.isArray(savedPrefs.recentColors) && savedPrefs.recentColors.length > 0
    ? savedPrefs.recentColors
    : ['#141414', '#ffffff', '#ef4444', '#3b82f6', '#10b981', '#f59e0b'],

  layers: createDefaultLayers(),
  activeLayerId: 'layer-1',
  selectedLayerIds: ['layer-1'],

  undoStack: [],
  redoStack: [],
} satisfies Partial<HarmonyState>);
