import { useCallback, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { useHarmonyStore, type HarmonyState } from '../../store/useHarmonyStore';
import type { DrawingLayer } from '../../types/harmony';
import { trackTimelineDrag, trackRulerDrag, type RulerGesture, type DragPreview, type DragKind } from './timelineDrag';

interface GestureOptions extends Pick<HarmonyState, 'currentFrame' | 'totalFrames' | 'timelineCellWidth'> {
  hidden: boolean;
  rulerRef: RefObject<HTMLDivElement | null>;
  triggerAudioScrub: (frame: number) => void;
  selectDestination: (layerId: string, frame: number) => void;
  savedStart: number;
  savedEnd: number;
}

export function useTimelineGestures({
  hidden, rulerRef, totalFrames, timelineCellWidth, triggerAudioScrub,
  savedStart, savedEnd, selectDestination
}: GestureOptions) {
  const sceneId = useHarmonyStore(s => s.activeSceneId);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [draggingOnion, setDraggingOnion] = useState<'prev' | 'next' | null>(null);
  const [rangePreview, setRangePreview] = useState<[number, number] | null>(null);
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const [playStart, playEnd] = rangePreview ?? [savedStart, savedEnd];
  const frameFromClientX = useCallback(
    (clientX: number) => {
      const el = rulerRef.current;
      // Read live instead of depending on currentFrame: that changed identity
      // every playback frame and defeated track memoization.
      if (!el) return useHarmonyStore.getState().currentFrame;
      const rect = el.getBoundingClientRect();
      const relX = clientX - rect.left;
      return Math.max(1, Math.min(totalFrames, Math.floor(relX / timelineCellWidth) + 1));
    },
    [rulerRef, totalFrames, timelineCellWidth]
  );

  const beginDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>, layer: DrawingLayer, frame: number, kind: DragKind) => {
    if (hidden || layer.locked || stop.current) return;
    stop.current = trackTimelineDrag(window, e, layer.id, frame, kind, frameFromClientX,
      useHarmonyStore.getState, next => {
        if (!next) stop.current = null;
        setPreview(next);
      }, selectDestination);
  }, [hidden, frameFromClientX, selectDestination]);

  const beginRuler = useCallback((e: ReactPointerEvent<HTMLDivElement>, kind: RulerGesture) => {
    if (hidden || e.button !== 0 || stop.current) return;
    setIsScrubbing(kind === 'scrub');
    setDraggingOnion(kind === 'prev' || kind === 'next' ? kind : null);
    stop.current = trackRulerDrag(window, e, kind, frameFromClientX, useHarmonyStore.getState,
      triggerAudioScrub, setRangePreview, () => {
        stop.current = null;
        setRangePreview(null);
        setIsScrubbing(false);
        setDraggingOnion(null);
      });
  }, [hidden, frameFromClientX, triggerAudioScrub]);

  useLayoutEffect(() => () => stop.current?.(), [sceneId, hidden, totalFrames, timelineCellWidth]);

  return useMemo(() => ({
    frameFromClientX, beginDrag, beginRuler, isScrubbing, draggingOnion, playStart, playEnd,
    resizingCel: preview?.kind === 'resize' ? preview : null,
    movingCel: preview?.kind === 'resize' ? null : preview
  }), [frameFromClientX, beginDrag, beginRuler, isScrubbing, draggingOnion, playStart, playEnd, preview]);
}
