import type { PlaybackCache } from '../canvas/playbackCache';
import type { DrawingLayer, PostProcessSettings } from '../../types/harmony';
import { playbackCacheLayout } from '../../utils/bitmapBudget';

export interface PlaybackStageInputs {
  playback: PlaybackCache;
  layers: DrawingLayer[];
  postProcess: PostProcessSettings;
  cameraViewMode: boolean;
  canvasWidth: number;
  canvasHeight: number;
  imageTick: number;
  lightTable: boolean;
  activeLayerId: string;
  currentFrame: number;
  isPlaying: boolean;
  /** Snapshot/export nunca usa o frame composto reduzido do cache. */
  snapshot: boolean;
  /** Viewport reduzida/infinita compõe em espaço de tela, não de documento. */
  viewport: boolean;
  transparentPaper: boolean;
  comparingPost: boolean;
  draftStroke: boolean;
  transformActive: boolean;
  liquifyActive: boolean;
  previewActive: boolean;
  hasOnion: boolean;
  studyActive: boolean;
}

/**
 * Decide o uso do cache de playback num desenho do palco.
 *
 * No play, prepara a chave (invalidação por frame) e devolve o hit; quem
 * chama captura o frame composto quando `capture` é true. No scrub, só lê
 * via peek: reaproveita o frame quando ele é exatamente o que seria
 * pintado, sem capturar fora do play (não força o caminho offscreen nem
 * troca as bandas), sem onion (o frame cacheado não tem vizinhos) e sem
 * estudo (não entra na chave).
 */
export function playbackStageHit(inputs: PlaybackStageInputs) {
  const compositeSafe =
    !inputs.snapshot &&
    !inputs.viewport &&
    !inputs.transparentPaper &&
    !inputs.comparingPost &&
    !inputs.draftStroke &&
    !inputs.transformActive &&
    !inputs.liquifyActive &&
    !inputs.previewActive;
  const capture = compositeSafe && inputs.isPlaying;
  const scrub = compositeSafe && !inputs.isPlaying && !inputs.hasOnion && !inputs.studyActive;
  if (!capture && !scrub) return { hit: undefined, capture: false };
  const key = {
    layersRef: inputs.layers,
    postProcessRef: inputs.postProcess,
    cameraViewMode: inputs.cameraViewMode,
    width: inputs.canvasWidth,
    height: inputs.canvasHeight,
    imageTick: inputs.imageTick,
    lightTable: inputs.lightTable,
    activeLayerId: inputs.activeLayerId
  };
  if (capture) {
    inputs.playback.prepare(key);
    return { hit: inputs.playback.get(inputs.currentFrame), capture: true };
  }
  return { hit: inputs.playback.peek(key, inputs.currentFrame), capture: false };
}

// Capture the composed frame into the playback cache at its layout size.
export function capturePlaybackFrame(
  playback: PlaybackCache, frame: number, canvas: HTMLCanvasElement,
  width: number, height: number, eco: boolean
) {
  const { cw, ch, maxPlaybackFrames } = playbackCacheLayout(width, height, eco);
  playback.capture(frame, canvas, cw, ch, maxPlaybackFrames);
}
