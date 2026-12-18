import { BlurPreview } from './blurPreview';
import { artworkLayers } from '../../store/layerPresentation';
import { exposePost, hasPostLayer } from './postProjection';
import { hasActivePostProcess } from '../../utils/postProcessUtils';
import { exposeComposition } from '../../utils/sharedBands';
import type { useStageScene } from './useStageScene';
import { createPlaybackCache } from '../canvas/playbackCache';
import { createLivePaint } from '../canvas/livePaint';
import { LiveComposition } from '../canvas/liveComposition';
import { exposeStageBitmaps, type LayerBitmapCache } from '../../utils/layerHistoryCache';
import { useRef, useEffect, useState, useCallback } from 'react';
import { Stroke } from '../../types/harmony';
import { createLiveDabState, type LiveDabState } from '../../utils/canvasRenderer';
type Inputs = {
  scene: Pick<ReturnType<typeof useStageScene>,
    'blurPreview' | 'activeLayerId' | 'currentFrame' | 'symmetrySettings' | 'symmetryMode' | 'layers' | 'postProcess' |
    'isPlaying' | 'infiniteCanvas' | 'transparentPaper'>;
};

function releaseCanvas(ref: { current: HTMLCanvasElement | null }) {
  const canvas = ref.current;
  if (!canvas) return;
  ref.current = null;
  canvas.width = canvas.height = 0;
}

export function useStageSurfaces({ scene }: Inputs) {
  const { symmetrySettings, symmetryMode } = scene;
  const layers = artworkLayers(scene.layers);

  const containerRef = useRef<HTMLDivElement>(null);
  const containerRectRef = useRef<DOMRect | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [canvasRecoveryKey, setCanvasRecoveryKey] = useState(0);

  const layerBufferRef = useRef<HTMLCanvasElement | null>(null);
  const liveStrokeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveStrokeIdRef = useRef<string | null>(null);
  const liveDabStateRef = useRef<LiveDabState>(createLiveDabState());
  const symmetryDabs = useRef<LiveDabState[]>([]);
  const liveGeometry = useRef<{
    settings: typeof symmetrySettings;
    mode: typeof symmetryMode;
    width: number;
    height: number;
  } | null>(null);
  const liveStrokeRenderedCountRef = useRef<number>(0);
  const [liveComposition] = useState(() => new LiveComposition());
  const layerBitmapCacheRef = useRef<LayerBitmapCache>(new Map());
  useEffect(() => exposeComposition(liveComposition), [liveComposition]);
  useEffect(() => exposeStageBitmaps(layerBitmapCacheRef.current), []);

  const clipGroupCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const clipBlendScratchRef = useRef<HTMLCanvasElement | null>(null);
  const postProcessCanvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(()=>exposePost(postProcessCanvasRef),[]);
  // Playback copies frames from this same surface. Keep it through transient
  // drawing and comparison states, but release its 4 bytes/pixel once idle.
  const keepPostSurface = hasActivePostProcess(scene.postProcess) || (!scene.infiniteCanvas && hasPostLayer(scene.layers)) ||
    (scene.isPlaying && !scene.infiniteCanvas && !scene.transparentPaper);
  useEffect(() => {
    if (!keepPostSurface) releaseCanvas(postProcessCanvasRef);
  }, [keepPostSurface]);
  const [playback] = useState(createPlaybackCache);
  const clearPlaybackCache = playback.clear;
  const eyedropperCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eyedropperKeyRef = useRef<string>('');
  const eyedropperLayersRef = useRef<typeof layers | null>(null);
  const [viewportTick, setViewportTick] = useState(0);

  const [imageTick, setImageTick] = useState(0);

  const [{ drawStageRef, cancelLivePaint, scheduleLivePaint }] = useState(() => createLivePaint(window));

  const [blurJob] = useState(() => new BlurPreview());
  useEffect(() => {
    if (!scene.blurPreview) blurJob.clear();
    return () => blurJob.clear();
  }, [blurJob, !!scene.blurPreview, scene.activeLayerId, scene.currentFrame]);
  const hsvPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hsvPreviewKeyRef = useRef<string>('');
  const hsvPreviewStrokesRef = useRef<Stroke[] | null>(null);

  const clearLayers = useCallback(() => {
    for (const { canvas } of layerBitmapCacheRef.current.values()) {
      canvas.width = canvas.height = 0;
    }
    layerBitmapCacheRef.current.clear();
    liveComposition.clear();
  }, [liveComposition]);

  const releaseBuffers = useCallback(() => {
    cancelLivePaint();
    clearLayers();
    clearPlaybackCache();
    for (const ref of [
      layerBufferRef,
      liveStrokeCanvasRef,
      hsvPreviewCanvasRef,
      clipGroupCanvasRef,
      clipBlendScratchRef,
      postProcessCanvasRef,
      eyedropperCanvasRef
    ]) {
      releaseCanvas(ref);
    }
    eyedropperKeyRef.current = hsvPreviewKeyRef.current = '';
    eyedropperLayersRef.current = hsvPreviewStrokesRef.current = null;
    liveStrokeIdRef.current = liveGeometry.current = null;
    liveStrokeRenderedCountRef.current = 0;
    liveDabStateRef.current = createLiveDabState();
    symmetryDabs.current = [];
  }, [cancelLivePaint, clearLayers, clearPlaybackCache]);

  useEffect(
    () => () => {
      releaseBuffers();
      drawStageRef.current = null;
    },
    [releaseBuffers, drawStageRef]
  );

  // Identity-only cache keys must not pin an obsolete project or undo branch.
  useEffect(() => {
    eyedropperLayersRef.current = null;
    hsvPreviewStrokesRef.current = null;
  }, [layers]);

  return {
    clearLayers,
    releaseBuffers,
    cancelLivePaint,
    layerBitmapCacheRef,
    liveComposition,
    layerBufferRef,
    liveStrokeCanvasRef,
    hsvPreviewCanvasRef,
    clipGroupCanvasRef,
    postProcessCanvasRef,
    clearPlaybackCache,
    eyedropperCanvasRef,
    liveStrokeIdRef,
    liveStrokeRenderedCountRef,
    setViewportTick,
    canvasRef,
    scheduleLivePaint,
    canvasRecoveryKey,
    containerRef,
    containerRectRef,
    setImageTick,
    imageTick,
    viewportTick,
    setCanvasRecoveryKey,
    playback,
    liveGeometry,
    liveDabStateRef,
    symmetryDabs,
    blurJob,
    hsvPreviewKeyRef,
    hsvPreviewStrokesRef,
    clipBlendScratchRef,
    drawStageRef,
    eyedropperKeyRef,
    eyedropperLayersRef
  };
}
