import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStudyPreview } from './useStudyPreview';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageFeedback } from './useStageFeedback';
import { createPointerMapper } from '../canvas/pointerInput';
import { useEllipseRuler } from '../canvas/EllipseRuler';
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { type Point } from '../../types/harmony';
type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'isDrawing'>;
  transformState: Pick<ReturnType<typeof useStageTransform>, 'transformActive'>;
  studyView: Pick<ReturnType<typeof useStudyPreview>, 'studyScene'>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'containerRef' | 'containerRectRef' | 'scheduleLivePaint'>;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'lastCursorLocalRef' | 'cursorInsideCanvasRef'>;
};

export function useStageRulers({ scene, gesture, transformState, studyView, surfaces, feedback }: Inputs) {
  const {
    canvasWidth,
    canvasHeight,
    isPlaying,
    cropMode,
    activeSceneId,
    panX,
    panY,
    rotation,
    zoom,
    flipX,
    cameraViewMode,
    layers,
    currentFrame,
    activeTool,
    activeLayerId
  } = scene;
  const { isDrawing } = gesture;
  const { transformActive } = transformState;
  const { studyScene } = studyView;
  const { containerRef, containerRectRef, scheduleLivePaint } = surfaces;
  const { lastCursorLocalRef, cursorInsideCanvasRef } = feedback;

  const ellipseRuler = useEllipseRuler(
    canvasWidth,
    canvasHeight,
    isDrawing || isPlaying || transformActive || cropMode || (studyScene !== null && studyScene === activeSceneId)
  );

  const mapPointer = React.useMemo(
    () =>
      createPointerMapper({
        panX,
        panY,
        rotation,
        zoom,
        flipX,
        canvasWidth,
        canvasHeight,
        cameraViewMode,
        layers,
        currentFrame
      }),
    [panX, panY, rotation, zoom, flipX, canvasWidth, canvasHeight, cameraViewMode, layers, currentFrame]
  );
  const screenToCanvas = useCallback(
    (clientX: number, clientY: number): Point => {
      const el = containerRef.current;
      return el ? mapPointer(clientX, clientY, containerRectRef.current || el.getBoundingClientRect()) : { x: 0, y: 0 };
    },
    [mapPointer]
  );

  const lineAnchor = useRef<{ id: string; point: Point } | null>(null);
  const connecting = useRef<Point | null>(null);
  const linePreview = useRef<Point | null>(null);
  const lastLinePoint = useCallback(() => {
    const anchor = lineAnchor.current;
    if (!anchor || !['brush', 'pencil', 'eraser'].includes(activeTool)) return null;
    const layer = layers.find((l) => l.id === activeLayerId);
    const marks = layer?.frames[currentFrame];
    if (!marks?.some((st) => st.id === anchor.id)) return null;
    return anchor.point;
  }, [layers, activeLayerId, currentFrame, activeTool]);
  useEffect(() => {
    lineAnchor.current = null;
    linePreview.current = null;
    connecting.current = null;
  }, [activeSceneId, currentFrame, activeLayerId]);
  useEffect(() => {
    const clear = () => {
      if (linePreview.current) {
        linePreview.current = null;
        scheduleLivePaint();
      }
    };
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' || e.repeat || e.ctrlKey || e.altKey || isDrawing || !lastLinePoint()) return;
      const cursor = lastCursorLocalRef.current,
        box = containerRef.current?.getBoundingClientRect();
      if (!cursorInsideCanvasRef.current || !cursor || !box) return;
      linePreview.current = screenToCanvas(box.left + cursor.x, box.top + cursor.y);
      scheduleLivePaint();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') clear();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
    };
  }, [isDrawing, lastLinePoint, screenToCanvas, scheduleLivePaint]);

  const [mixerStamp, setMixerStamp] = useState<import('../../utils/stampLibrary').Stamp>();

  return {
    ellipseRuler,
    linePreview,
    lastLinePoint,
    screenToCanvas,
    mixerStamp,
    connecting,
    lineAnchor,
    setMixerStamp,
    mapPointer
  };
}
