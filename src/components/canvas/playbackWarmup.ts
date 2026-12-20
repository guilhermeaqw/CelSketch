import type { DrawingLayer, PostProcessSettings } from '../../types/harmony';
import { renderFrameToCanvas } from '../../utils/canvasRenderer';
import { playbackCacheLayout } from '../../utils/bitmapBudget';
import { globalEcoMode } from '../../utils/renderQuality';
import { hasActivePostProcess } from '../../utils/postProcessUtils';
import type { createPlaybackCache } from './playbackCache';
import { createDeferredWork } from '../../utils/deferredWork';

interface PlaybackScene {
  layers: DrawingLayer[];
  postProcess: PostProcessSettings;
  cameraViewMode: boolean;
  width: number;
  height: number;
  imageTick: number;
  activeLayerId: string;
  currentFrame: number;
  totalFrames: number;
}

function renderPreview(scene: PlaybackScene, frame: number, w: number, h: number) {
  const { width, height, layers, cameraViewMode, postProcess } = scene;
  const source = document.createElement('canvas');
  source.width = width;
  source.height = height;
  renderFrameToCanvas(source, layers, frame, width, height, '#ffffff', cameraViewMode,
    hasActivePostProcess(postProcess) ? postProcess : null);
  if (width === w && height === h) return source;
  try {
    const scaled = document.createElement('canvas');
    scaled.width = w;
    scaled.height = h;
    const ctx = scaled.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, w, h);
    return scaled;
  } finally {
    source.width = source.height = 0;
  }
}

export function schedulePlaybackWarmup(cache: ReturnType<typeof createPlaybackCache>, scene: PlaybackScene) {
  const { layers, postProcess, cameraViewMode, width, height, imageTick, activeLayerId, totalFrames, currentFrame } = scene;
  // Warmup é o trabalho menos urgente pós pen-up: quiet longo, um frame por
  // fatia de idle e pausa total com a caneta no papel. O efeito que chama
  // isto cancela e reagenda a cada edição, então rajadas coalescem aqui.
  let disposed = false;
  let prepared = false;
  let step = 0;
  const limit = Math.min(6, totalFrames - 1);
  const deferred = createDeferredWork(() => {
    if (disposed || step >= limit) return;
    if (!prepared) {
      prepared = true;
      cache.prepare({ layersRef: layers, postProcessRef: postProcess, cameraViewMode, width, height,
        imageTick, lightTable: false, activeLayerId });
    }
    // Eco vale também no warmup: sem isto ele enchia o cache no layout
    // normal (1280px/fatia de 200 MiB) mesmo com o teto eco de 48 MiB.
    const { cw, ch, maxPlaybackFrames } = playbackCacheLayout(width, height, globalEcoMode);
    const frame = (currentFrame + step++) % totalFrames + 1;
    if (cache.canWarm(frame, maxPlaybackFrames)) {
      const preview = renderPreview(scene, frame, cw, ch);
      if (preview) cache.storeWarm(frame, preview, maxPlaybackFrames);
    }
    if (!disposed && step < limit) deferred.schedule(0);
  }, { quietMs: 500, maxWaitMs: 4000, idleTimeoutMs: 600 });
  deferred.schedule();
  return () => {
    disposed = true;
    deferred.cancel();
  };
}
