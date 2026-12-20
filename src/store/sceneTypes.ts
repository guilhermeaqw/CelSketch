import type {
  Point,
  ColourSwatch,
  DrawingLayer,
  PostProcessSettings,
  RefBoardData,
  SceneNotesData,
  SymmetrySettings
} from '../types/harmony';
import type { SavedStudy } from '../types/study';

export interface HistorySnapshot {
  selectionOnly?: boolean;
  selection?: { polys: Point[][] | null; inverted: boolean };
  postProcess?: PostProcessSettings;
  study?: SavedStudy;
  layers: DrawingLayer[];
  activeLayerId?: string;
  selectedLayerIds?: string[];
  canvasWidth?: number;
  canvasHeight?: number;
  totalFrames?: number;
  playStart?: number;
  playEnd?: number;
}

export interface AudioTrackData {
  name: string;
  filePath?: string;
  objectUrl: string;
  peaks: number[];
  duration: number;
}

export interface SceneTab {
  symmetrySettings?: SymmetrySettings;
  symmetryMode?:'vertical'|'none';
  infiniteCanvas?: boolean;
  dpi?: number;
  layerPaper?: boolean;
  id: string;
  name: string;
  path: string | null;
  isDirty: boolean;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  playStart: number;
  playEnd: number;
  currentFrame: number;
  /**
   * Populated only for inactive tabs. The active tab keeps an empty array here
   * to avoid retaining evicted artwork. Read HarmonyState.layers for the active
   * scene, including saves and recovery. syncActiveTabInList parks it on switch.
   */
  layers: DrawingLayer[];
  activeLayerId: string;
  selectedLayerIds: string[];
  swatches: ColourSwatch[];
  activeSwatchId: string;
  timelineMarkers: Record<number, string>;
  audioTrack: AudioTrackData | null;
  postProcess?: PostProcessSettings;
  referenceBoard: RefBoardData;
  study?: SavedStudy;
  sceneNotes: SceneNotesData;
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
}
