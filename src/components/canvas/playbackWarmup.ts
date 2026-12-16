import type { DrawingLayer, PostProcessSettings } from '../../types/harmony';
import { renderFrameToCanvas } from '../../utils/canvasRenderer';
import { playbackCacheLayout } from '../../utils/bitmapBudget';
import { hasActivePostProcess } from '../../utils/postProcessUtils';
import type { createPlaybackCache } from './playbackCache';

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
  const idle = typeof window.requestIdleCallback === 'function' && typeof window.cancelIdleCallback === 'function';
  let disposed = false;
  let pending: number | undefined;
  const timer = window.setTimeout(() => {
    if (disposed) return;
    cache.prepare({ layersRef: layers, postProcessRef: postProcess, cameraViewMode, width, height,
      imageTick, lightTable: false, activeLayerId });
    const { cw, ch, maxPlaybackFrames } = playbackCacheLayout(width, height, false);
    const limit = Math.min(6, totalFrames - 1);
    let step = 0;
    function enqueue() {
      pending = idle ? window.requestIdleCallback(warm, { timeout: 600 }) : window.setTimeout(warm, 40);
    }
    function warm() {
      pending = undefined;
      if (disposed || step >= limit) return;
      const frame = (currentFrame + step++) % totalFrames + 1;
      if (cache.canWarm(frame, maxPlaybackFrames)) {
        const preview = renderPreview(scene, frame, cw, ch);
        if (preview) cache.storeWarm(frame, preview, maxPlaybackFrames);
      }
      if (!disposed && step < limit) enqueue();
    }
    enqueue();
  }, 500);
  return () => {
    disposed = true;
    window.clearTimeout(timer);
    if (pending === undefined) return;
    if (idle) window.cancelIdleCallback(pending);
    else window.clearTimeout(pending);
  };
}
