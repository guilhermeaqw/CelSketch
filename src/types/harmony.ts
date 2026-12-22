import type { SavedStudy } from './study';
export type {
  InstallMode, RecoveryEntry,
  UpdateCheckResult,
  UpdateDownloadProgress
} from './desktopBridge';
export type ToolId =
  | 'select'
  | 'contour'
  | 'lasso'
  | 'polylasso'
  | 'lassofill'
  | 'polylassofill'
  | 'rectselect'
  | 'ellipseselect'
  | 'magicwand'
  | 'brush'
  | 'pencil'
  | 'eraser'
  | 'liquify'
  | 'paint'
  | 'enclosefill'
  | 'gradient'
  | 'line'
  | 'rectangle'
  | 'curve' | 'ellipse'
  | 'polygon'
  | 'star'
  | 'arrow'
  | 'text'
  | 'eyedropper'
  | 'hand'
  | 'zoom';

export type ArtLayerId = 'OL' | 'LA' | 'CA' | 'UL';

export type BrushPresetId =
  | 'csp_line'
  | 'csp_sketch'
  | 'sai_pen'
  | 'sketch_graphite'
  | 'sai_pencil'
  | 'air_soft' | 'sai_airbrush'
  | 'sai_brush'
  | 'sai_water'
  | 'sai_marker'
  | 'fio_ink'
  | 'node_kuro'
  | 'node_mina'
  | 'node_trama'
  | 'node_sumi'
  | 'sai_inkpen'
  | 'sai_binary'
  | 'sai_opacity_pen'
  | 'blur_soft'
  | 'blur_drag' | 'blur_smudge'
  | `smudge:${string}`;

export interface SymmetrySettings {
  mode: 'vertical' | 'horizontal' | 'cross' | 'radial';
  x: number | null;
  y: number | null;
  sectors: number;
}

export interface Point {
  elapsedMs?: number;
  x: number;
  y: number;
  pressure?: number;
}

export interface Stroke {
  id: string;
  tool: 'brush' | 'pencil' | 'eraser' | 'line' | 'rectangle' | 'curve' | 'ellipse' | 'polygon' | 'star' | 'arrow' | 'fill' | 'erase_poly' | 'image' | 'text' | 'gradient';
  preset?: BrushPresetId;
  artLayer: ArtLayerId;
  swatchId: string;
  color: string;
  secondaryColor?: string;
  gradientMode?: 'linear' | 'radial';
  gradientToTransparent?: boolean;
  size: number;
  minSizeRatio?: number;
  pressureMapping?: { stamp?:import('../utils/stampLibrary').Stamp; shapeCode?:import('../utils/brushProgram').Program; originalInk?:boolean; sizeCode?:import('../utils/brushProgram').Program; inkCode?:import('../utils/brushProgram').Program; seed?:number; size: readonly [number,number]; opacity: readonly [number,number] };
  opacity: number;
  mirroredStampWidth?: number;
  smoothEdges?: boolean;
  smoothing: number;
  points: Point[];
  extraPolys?: Point[][];
  clipPolys?: Point[][];
  clipInverted?: boolean;
  filled?: boolean;
  polygonSides?: number;
  /** Radians around the center of the unrotated shape box. */
  ellipseQuad?: boolean;
  shapeRotationRad?: number;
  inverted?: boolean;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  textMatrix?: [number, number, number, number]; // Canvas a,b,c,d relative to points[0]
  fontBold?: boolean;
  fontItalic?: boolean;
  imageDataUrl?: string;
  imageX?: number;
  imageY?: number;
  imageW?: number;
  imageH?: number;
  imageQuad?: { tl: Point; tr: Point; br: Point; bl: Point };
  hsvFilter?: { h: number; s: number; v: number; colorize?: boolean };
  hsvFilters?: Array<{ h: number; s: number; v: number; colorize?: boolean }>;
  levelsFilters?: Array<{ blackPoint: number; gamma: number; whitePoint: number; brightness: number; contrast: number }>;
  alphaLock?: boolean;
  dabErase?: boolean; // dab-engine eraser; absent = legacy replay (old projects)
}

export interface ColourSwatch {
  id: string;
  name: string;
  hex: string;
  alpha: number;
}

export type KeyframeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold';

export type CameraEffectType =
  | 'impact_shake'
  | 'wind_sway'
  | 'handheld'
  | 'earthquake'
  | 'punch_zoom'
  | 'heartbeat'
  | 'float_drift';

export interface CameraEffect {
  id: string;
  type: CameraEffectType;
  name: string;
  enabled: boolean;
  startFrame: number;
  duration: number; // ignored when wholeScene === true
  wholeScene?: boolean;
  intensity: number; // 1 .. 100
  speed: number; // 0.25 .. 3.0
  seed: number;
}

export interface CameraKeyframe {
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  easing?: KeyframeEasing;
}

export interface LayerTransformKeyframe {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

export interface LayerEffects {
  curveMid?: number;
  curvePoints?: [number,number][];
  blur: number;
  glow: number;
  glowColor: string;
  dropShadow: boolean;
  outline?: { enabled:boolean; width:number; color:string; blur:number };
}

export type PoseTag = 'key' | 'breakdown' | 'inbetween';

export interface DrawingLayer {
  background?: boolean;
  adjustment?: boolean;
  postProcess?: PostProcessSettings;
  fillSourceId?: string;
  id: string;
  name: string;
  type: 'drawing' | 'peg' | 'camera' | 'folder';
  parentId?: string | null;
  visible: boolean;
  locked: boolean;
  solo: boolean;
  holdFrames?: boolean;
  alphaLock?: boolean;
  clippingMask?: boolean;
  maskLayerId?: string; paintMask?: boolean;
  collapsed?: boolean;
  opacity: number;
  blendMode?: GlobalCompositeOperation;
  effects?: LayerEffects;
  keyframes?: Record<number, LayerTransformKeyframe>;
  cameraKeyframes?: Record<number, CameraKeyframe>;
  cameraEffects?: CameraEffect[];
  // Exposure duration per drawing start frame (e.g. { 1: 3 } means frame 1 holds across frames 1, 2, 3)
  celDurations?: Record<number, number>;
  completedSheets?: number[];
  frameTags?: Record<number, PoseTag>;
  tagColor: string;
  frames: Record<number, Stroke[]>; // 1-based frame numbers
  // Node view position
  nodeX: number;
  nodeY: number;
}

export interface PostProcessSettings {
  enabled: boolean;
  bloomIntensity: number;
  bloomRadius: number;
  bloomThreshold: number;
  chromaticAberration: number;
  vignette: number;
  motionBlur: number;
  motionBlurAngle: number;
  filmGrain: number;
}

export interface TaskCategory {
  id: string;
  name: string;
  color: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  tag?: string;
}

export interface ChecklistGroup {
  id: string;
  title: string;
  categoryId?: string;
  collapsed?: boolean;
  items: ChecklistItem[];
}

export interface SceneNotesData {
  notes: string;
  checklist: ChecklistItem[];
  checklists?: ChecklistGroup[];
  categories?: TaskCategory[];
}

export interface RefBoardData {
  view?: { zoom: number; pan: { x: number; y: number } };
  items: Array<{
    id: string;
    kind: 'image' | 'gif' | 'video' | 'text' | 'checklist' | 'drawing';
    src?: string;
    name?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    flipX?: boolean;
    rotation?: number;
    groupId?: string | null;
    text?: string;
    links?: string[];
    tasks?: {text:string; done:boolean}[];
    ink?: string;
    marks?: [number,number][][];
    noteColor?: string;
    fontSize?: number;
  }>;
  groups: Array<{ id: string; name: string; color: string; parentId?: string }>;
  grayscale?: boolean;
}

export interface HarmonyProjectData {
  symmetrySettings?: SymmetrySettings;
  symmetryMode?:'vertical'|'none';
  infiniteCanvas?: boolean;
  dpi?: number;
  layerPaper?: boolean;
  version: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  playStart?: number;
  playEnd?: number;
  timelineMarkers?: Record<number, string>;
  audioTrackPath?: string | null;
  postProcess?: PostProcessSettings;
  referenceBoard?: RefBoardData;
  study?: SavedStudy;
  sceneNotes?: SceneNotesData;
  swatches: ColourSwatch[];
  layers: DrawingLayer[];
}
