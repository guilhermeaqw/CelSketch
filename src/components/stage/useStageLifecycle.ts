import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageFeedback } from './useStageFeedback';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSelection } from './useStageSelection';
import type { useStageRulers } from './useStageRulers';
import type { useStageTransform } from './useStageTransform';
import type { useStageScene } from './useStageScene';
import { useEffect } from 'react';
import { setGlobalEcoMode } from '../../utils/canvasRenderer';
import { requestMemoryEnforce } from '../../utils/memoryGovernor';
type Inputs = {
  surfaces: ReturnType<typeof useStageSurfaces>;
  feedback: Pick<
    ReturnType<typeof useStageFeedback>,
    'pickedToastTimerRef' | 'brushSizeHudTimerRef' | 'fillToastTimerRef'
  >;
  gesture: ReturnType<typeof useStrokeSession>;
  selection: Pick<
    ReturnType<typeof useStageSelection>,
    | 'setIsDraggingSelection'
    | 'freeLasso'
    | 'setSelectionPolys'
    | 'setLassoPoints'
    | 'setLassoClosed'
    | 'setLassoInverted'
    | 'setSelectShapeStart'
  >;
  ruler: Pick<ReturnType<typeof useStageRulers>, 'ellipseRuler'>;
  transformState: Pick<
    ReturnType<typeof useStageTransform>,
    | 'setTransformActive'
    | 'setTransformQuad'
    | 'setActiveTransformHandle'
    | 'setTransformDragStart'
    | 'setHoverTransformHandle'
  >;
  scene: Pick<
    ReturnType<typeof useStageScene>,
    'activeSceneId' | 'activeTool' | 'selectedLayerIds' | 'activeLayerId' | 'currentFrame' | 'isEcoMode' | 'graphics'
  >;
};

export function useStageLifecycle({ surfaces, feedback, gesture, selection, ruler, transformState, scene }: Inputs) {
  const {
    releaseBuffers,
    clearLayers,
    clearPlaybackCache,
    setViewportTick,
    canvasRef,
    scheduleLivePaint,
    canvasRecoveryKey,
    containerRef,
    containerRectRef,
    setImageTick
  } = surfaces;
  const { pickedToastTimerRef, brushSizeHudTimerRef, fillToastTimerRef } = feedback;
  const {
    liquifySessionRef,
    draftStrokeRef,
    stabilizerCursorRef,
    setIsDrawing,
    setTextDraft,
    isDrawing,
    liquifyLastPtRef,
    enclosePointsRef,
    encloseActiveRef,
    textDraft
  } = gesture;
  const { freeLasso, setSelectionPolys, setLassoPoints, setLassoClosed, setLassoInverted, setSelectShapeStart } =
    selection;
  const { ellipseRuler } = ruler;
  const {
    setTransformActive,
    setTransformQuad,
    setActiveTransformHandle,
    setTransformDragStart,
    setHoverTransformHandle
  } = transformState;
  const { activeSceneId, activeTool, activeLayerId, currentFrame, isEcoMode, graphics } = scene;

  useEffect(() => {
    return () => {
      if (pickedToastTimerRef.current !== null) window.clearTimeout(pickedToastTimerRef.current);
      if (brushSizeHudTimerRef.current !== null) window.clearTimeout(brushSizeHudTimerRef.current);
      if (fillToastTimerRef.current !== null) window.clearTimeout(fillToastTimerRef.current);
      if (liquifySessionRef.current) {
        liquifySessionRef.current.canvas.width = 0;
        liquifySessionRef.current.canvas.height = 0;
        liquifySessionRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    releaseBuffers();
    freeLasso.current = null;
    ellipseRuler.append.current = null;
    draftStrokeRef.current = null;
    stabilizerCursorRef.current = null;
    gesture.activePointer.current = null;
    gesture.cameraDragRef.current = null;
    gesture.enclosePointsRef.current = [];
    gesture.encloseActiveRef.current = false;
    gesture.setIsPanning(false);
    gesture.setIsRotating(false);
    gesture.setDraggingVpIndex(null);
    selection.setIsDraggingSelection(false);
    setSelectShapeStart(null);
    setIsDrawing(false);
    setSelectionPolys([]);
    setLassoPoints([]);
    setLassoClosed(false);
    setLassoInverted(false);
    setTransformActive(false);
    setTransformQuad(null);
    setActiveTransformHandle(null);
    setTransformDragStart(null);
    setHoverTransformHandle(null);
    if (liquifySessionRef.current) {
      liquifySessionRef.current.canvas.width = 0;
      liquifySessionRef.current.canvas.height = 0;
      liquifySessionRef.current = null;
    }
    setTextDraft(null);
    setViewportTick((t) => t + 1);
    // Troca de cena: superfícies da cena anterior saíram; se o total global
    // ainda passa do teto (outras abas/caches), pede o despejo em idle.
    requestMemoryEnforce();
  }, [activeSceneId, releaseBuffers]);

  // Recover automatically if Chromium GPU 2D canvas context is ever lost
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onLost = (e: Event) => {
      e.preventDefault();
    };
    const onRestored = () => {
      releaseBuffers();
      setViewportTick((t) => t + 1);
      scheduleLivePaint();
    };
    canvas.addEventListener('contextlost', onLost);
    canvas.addEventListener('contextrestored', onRestored);
    return () => {
      canvas.removeEventListener('contextlost', onLost);
      canvas.removeEventListener('contextrestored', onRestored);
    };
  }, [canvasRecoveryKey, scheduleLivePaint]);

  // Cache container bounding rect & repaint cleanly whenever window or DockablePanel splitters resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateRect = () => {
      containerRectRef.current = el.getBoundingClientRect();
      setViewportTick((t) => t + 1);
    };
    updateRect();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateRect);
      ro.observe(el);
    }
    window.addEventListener('resize', updateRect);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateRect);
    };
  }, []);

  // Reset in-progress drawing states cleanly if the user switches tool mid-drag
  useEffect(() => {
    if (isDrawing) {
      setIsDrawing(false);
      ellipseRuler.append.current = null;
      draftStrokeRef.current = null;
      stabilizerCursorRef.current = null;
      if (liquifySessionRef.current) {
        liquifySessionRef.current.canvas.width = 0;
        liquifySessionRef.current.canvas.height = 0;
        liquifySessionRef.current = null;
      }
      liquifyLastPtRef.current = null;
      enclosePointsRef.current = [];
      encloseActiveRef.current = false;
      setSelectShapeStart(null);
    }
    if (activeTool !== 'text' && textDraft) {
      setTextDraft(null);
    }
  }, [activeTool, activeLayerId, currentFrame, scene.selectedLayerIds]);

  useEffect(() => {
    if (textDraft) setTextDraft(null);
  }, [activeLayerId, currentFrame]);

  useEffect(() => {
    setGlobalEcoMode(isEcoMode);
    clearLayers();
  }, [isEcoMode]);
  useEffect(() => {
    clearPlaybackCache();
  }, [clearPlaybackCache, graphics.playbackCache, isEcoMode]);

  useEffect(() => {
    let pending: number | undefined;
    const onImgLoaded = () => {
      if (pending !== undefined) return;
      pending = requestAnimationFrame(() => {
        pending = undefined;
        setImageTick(t => t + 1);
      });
    };
    window.addEventListener('celsketch:image-loaded', onImgLoaded);
    return () => {
      window.removeEventListener('celsketch:image-loaded', onImgLoaded);
      if (pending !== undefined) cancelAnimationFrame(pending);
    };
  }, []);
}
