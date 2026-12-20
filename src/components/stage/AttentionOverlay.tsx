import { useEffect, useState } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { attentionImage } from '../addVisualAttention';
import type { useStageScene } from './useStageScene';

type Props = { scene: ReturnType<typeof useStageScene>; drawing: boolean };

export function AttentionOverlay({ scene, drawing }: Props) {
  const enabled = useHarmonyStore(s => s.attentionMode);
  if (!enabled || scene.isPlaying || scene.cameraViewMode) return null;
  return <MapPreview key={[scene.activeSceneId, scene.currentFrame, scene.canvasWidth,
    scene.canvasHeight].join(':')} scene={scene} drawing={drawing} />;
}

// Preserve the last finished map until a replacement is ready. This overlay
// never enters document pixels, sampling, undo, timelapse or export.
function MapPreview({ scene, drawing }: Props) {
  const [url, setUrl] = useState<string>();
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const { layers, postProcess, panX, panY, rotation, flipX, zoom } = scene;
  useEffect(() => {
    if (drawing) return;
    const request = new AbortController();
    let pending: string | undefined;
    const timer = window.setTimeout(async () => {
      try {
        const image = await attentionImage(request.signal);
        if (!request.signal.aborted && image) {
          pending = URL.createObjectURL(image);
          const next = new Image();
          next.src = pending;
          await next.decode();
          if (request.signal.aborted) return;
          setUrl(pending);
          pending = undefined;
        }
      } catch (error) {
        if (!request.signal.aborted) {
          console.error('Mapa de calor indisponível', error);
          if (pending) URL.revokeObjectURL(pending);
        }
      }
    }, 260);
    return () => { clearTimeout(timer); request.abort(); if (pending) URL.revokeObjectURL(pending); };
  }, [drawing, layers, postProcess]);
  if (!url) return null;
  return <img alt="" draggable={false} src={url} data-attention-overlay=""
    style={{ position: 'absolute', opacity: 1, pointerEvents: 'none', userSelect: 'none',
      left: '50%', top: '50%', width: scene.canvasWidth, height: scene.canvasHeight,
      maxWidth: 'none', maxHeight: 'none', transformOrigin: '0 0',
      transform: 'translate(' + panX + 'px,' + panY + 'px) rotate(' + rotation +
        'deg) scale(' + (flipX ? -zoom : zoom) + ',' + zoom + ') translate(-50%,-50%)' }} />;
}
