import { invalidateSmudgeAppend } from '../../utils/smudgeAppend';
import { ownsPointer } from './pointerOwner';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStageScene } from './useStageScene';
import type { useStageCrop } from './useStageCrop';
import type { useStageSelection } from './useStageSelection';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageFeedback } from './useStageFeedback';
import type { useStageRulers } from './useStageRulers';
import { sameQuad } from '../canvas/perspectiveTransform';
import { commitLiquifySessionToStroke } from '../../utils/liquifyUtils';
import { commitDraftStroke } from './commitDraftStroke';
import { cloneQuad } from '../canvas/transformHelpers';
import React, { useEffect, useCallback } from 'react';
import { finishStageFill } from './finishStageFill';
import { reconcileAltHeld } from './altPickState';
import { finalizeLiveAdoption } from './finalizeLiveAdoption';
import { clearLiveAdoption } from '../../utils/layerHistoryCache';
import { createAdoptionSealer } from './sealLiveAdoption';
type Inputs = {
  gesture: ReturnType<typeof useStrokeSession>;
  transformState: ReturnType<typeof useStageTransform>;
  scene: ReturnType<typeof useStageScene>;
  crop: Pick<ReturnType<typeof useStageCrop>, 'setActiveCropHandle' | 'setCropDragStart'>;
  selection: ReturnType<typeof useStageSelection>;
  surfaces: Pick<
    ReturnType<typeof useStageSurfaces>,
    'layerBitmapCacheRef' | 'scheduleLivePaint' | 'liveStrokeIdRef' | 'liveStrokeRenderedCountRef' |
    'layerBufferRef' | 'liveStrokeCanvasRef' | 'liveDabStateRef' | 'liveAdoptionRef' | 'imageTick' |
    'symmetryDabs'
  >;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'showFillToast' | 'setEyedropperPreviewHex'>;
  ruler: Pick<ReturnType<typeof useStageRulers>, 'connecting' | 'lineAnchor' | 'ellipseRuler'>;
};

export function usePointerRelease({
  gesture,
  transformState,
  scene,
  crop,
  selection,
  surfaces,
  feedback,
  ruler
}: Inputs) {
  const {
    activePointer,
    cameraDragRef,
    draggingVpIndex,
    setDraggingVpIndex,
    isRotating,
    setIsRotating,
    isPanning,
    setIsPanning,
    drawingRef,
    liquifySessionRef,
    liquifyLastPtRef,
    setIsDrawing,
    encloseActiveRef,
    enclosePointsRef,
    draftStrokeRef,
    stabilizerCursorRef,
    shiftLineAxisRef,
    altHeld,
    setAltHeld
  } = gesture;
  const {
    transformActive,
    transformDragStart,
    transformQuad,
    setTransformQuadHistory,
    setTransformQuadRedo,
    setActiveTransformHandle,
    setTransformDragStart,
    setTransformQuad,
    commitTransform
  } = transformState;
  const {
    cropMode,
    activeTool,
    setFrameStrokes,
    captureTimelapseStep,
    isEcoMode
  } = scene;
  const { setActiveCropHandle, setCropDragStart } = crop;
  const {
    isDraggingSelection,
    setIsDraggingSelection,
    setDragLastPt,
    freeLasso,
    setLassoPoints,
    setLassoClosed,
    setSelectShapeStart,
    selectionOpModeRef,
    lassoPoints,
    closeLassoAndSelect,
    commitPolyFill
  } = selection;
  const { scheduleLivePaint, liveStrokeIdRef, liveStrokeRenderedCountRef } = surfaces;
  const { ellipseRuler } = ruler;

  const {curve,setCurve} = gesture;
  useEffect(()=>setCurve(null),[scene.activeTool,scene.activeLayerId,scene.activeSceneId,scene.currentFrame,
    scene.layers,scene.isPlaying,scene.cameraViewMode,transformState.transformActive]);
  const finishCurve = (stroke:typeof curve)=>{
    setCurve(null);
    if (stroke && scene.activeTool==='curve') commitDraftStroke(stroke,gesture,ruler,scene);
  };
  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ownsPointer(activePointer.current, event)) return;
    // Ending a pick drag without Alt held (keyup lost under pointer
    // capture) must not leave the temporary eyedropper active.
    if (event.altKey !== altHeld) {
      reconcileAltHeld(altHeld, { type: 'pointer', altKey: event.altKey }, setAltHeld, () =>
        feedback.setEyedropperPreviewHex(null)
      );
    }
    activePointer.current = null;
    if (cameraDragRef.current) {
      cameraDragRef.current = null;
      return;
    }
    if (draggingVpIndex !== null) {
      setDraggingVpIndex(null);
      return;
    }
    if (isRotating) {
      setIsRotating(false);
      return;
    }
    if (isPanning) {
      setIsPanning(false);
      return;
    }
    if (transformActive) {
      if (transformDragStart && transformQuad) {
        const s = transformDragStart.quad;
        if (!sameQuad(s, transformQuad)) {
          setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(s)]);
          setTransformQuadRedo([]);
        }
      }
      setActiveTransformHandle(null);
      setTransformDragStart(null);
      return;
    }
    if (cropMode) {
      setActiveCropHandle(null);
      setCropDragStart(null);
      return;
    }
    if (isDraggingSelection) {
      setIsDraggingSelection(false);
      setDragLastPt(null);
      return;
    }
    if (activeTool === 'liquify' && liquifySessionRef.current) {
      const session = liquifySessionRef.current;
      if (session.modified) {
        const committed = commitLiquifySessionToStroke(session);
        setFrameStrokes(committed ? [committed] : []);
        captureTimelapseStep();
      }
      session.canvas.width = 0;
      session.canvas.height = 0;
      liquifySessionRef.current = null;
      liquifyLastPtRef.current = null;
      setIsDrawing(false);
      return;
    }
    if ((activeTool === 'enclosefill' && encloseActiveRef.current) || (activeTool === 'lassofill' && freeLasso.current)) {
      return finishStageFill(scene, gesture, selection, surfaces, feedback.showFillToast, activeTool);
    }
    if ((activeTool === 'lasso' && freeLasso.current) || ((activeTool === 'rectselect' || activeTool === 'ellipseselect') && drawingRef.current)) {
      setIsDrawing(false);
      setSelectShapeStart(null);
      const opMode = selectionOpModeRef.current;
      selectionOpModeRef.current = 'replace';
      const polygon = freeLasso.current ?? lassoPoints;
      freeLasso.current = null;
      closeLassoAndSelect(polygon, false, opMode);
      return;
    }
    const activeDraft = draftStrokeRef.current;
    // A short pen gesture may end before React commits the drawing flag.
    if (activeDraft) {
      // Plain strokes have no copy tails to seal. The finalizer already
      // validates the buffer, cache and context before marking it ready.
      if (activeDraft.tool==='curve') {
        const a=activeDraft.points[0], b=activeDraft.points[activeDraft.points.length-1];
        if (a && b && Math.hypot(b.x-a.x,b.y-a.y)>.01) {
          const at=(t:number)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
          setCurve({...activeDraft,points:[a,at(1/3),at(2/3),b]});
        }
      } else if (scene.symmetryMode === 'none' && surfaces.liveAdoptionRef.current?.symmetryMode === 'none') {
        commitDraftStroke(activeDraft, gesture, ruler, scene, stroke =>
          finalizeLiveAdoption(surfaces, shiftLineAxisRef, isEcoMode, stroke, { endpointsHeldBack: true }));
      } else {
        const { finalizeAdoption, extendOfferToCopies } =
          createAdoptionSealer(surfaces, scene, shiftLineAxisRef, isEcoMode);
        commitDraftStroke(activeDraft, gesture, ruler, scene, finalizeAdoption, extendOfferToCopies);
      }
      ellipseRuler.append.current = null;
      draftStrokeRef.current = null;
      stabilizerCursorRef.current = null;
      liveStrokeIdRef.current = null;
      liveStrokeRenderedCountRef.current = 0;
      setIsDrawing(false);
    }
  };

  // On palm rejection / pointercancel, ABORT in-progress stroke instead of committing partial garbage!
  const handlePointerCancel = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const owner = activePointer.current;
    // An explicit cancel can be dispatched by the editor for a captured pen.
    // Lost capture, motion and commits still require the original event source.
    const explicitCancel = event.type === 'pointercancel' && owner?.isTrusted &&
      owner.pointerId === event.pointerId && owner.pointerType === event.pointerType;
    if (!explicitCancel && !ownsPointer(owner, event)) return;
    abortPointer();
  };

  const abortPointer = useCallback(() => {
    activePointer.current = null;
    if (freeLasso.current) {
      freeLasso.current = null;
      setLassoPoints([]);
    }
    cameraDragRef.current = null;
    setDraggingVpIndex(null);
    setIsRotating(false);
    setIsPanning(false);
    if (transformDragStart) setTransformQuad(transformDragStart.quad);
    setActiveTransformHandle(null);
    setTransformDragStart(null);
    setActiveCropHandle(null);
    setCropDragStart(null);
    setIsDraggingSelection(false);
    setDragLastPt(null);
    if (liquifySessionRef.current) {
      liquifySessionRef.current.canvas.width = 0;
      liquifySessionRef.current.canvas.height = 0;
      liquifySessionRef.current = null;
    }
    liquifyLastPtRef.current = null;
    enclosePointsRef.current = [];
    encloseActiveRef.current = false;
    setSelectShapeStart(null);
    ellipseRuler.append.current = null;
    draftStrokeRef.current = null;
    stabilizerCursorRef.current = null;
    liveStrokeIdRef.current = null;
    liveStrokeRenderedCountRef.current = 0;
    if (surfaces.layerBufferRef.current) invalidateSmudgeAppend(surfaces.layerBufferRef.current);
    surfaces.liveAdoptionRef.current = null;
    clearLiveAdoption(surfaces.layerBitmapCacheRef.current);
    setIsDrawing(false);
    scheduleLivePaint();
  }, [scheduleLivePaint, transformDragStart]);

  useEffect(() => {
    const onBlur = () => {
      if (activePointer.current !== null) abortPointer();
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [abortPointer]);

  const handleDoubleClick = () => {
    if (transformActive) {
      commitTransform();
      return;
    }
    // Remove duplicate trailing point caused by double-click's second pointerdown
    const cleanedPoly =
      lassoPoints.length >= 2 &&
      Math.hypot(
        lassoPoints[lassoPoints.length - 1].x - lassoPoints[lassoPoints.length - 2].x,
        lassoPoints[lassoPoints.length - 1].y - lassoPoints[lassoPoints.length - 2].y
      ) < 2
        ? lassoPoints.slice(0, -1)
        : lassoPoints;
    if (activeTool === 'polylassofill' && cleanedPoly.length >= 3) {
      commitPolyFill(cleanedPoly);
    } else if ((activeTool === 'polylasso' || activeTool === 'lasso') && cleanedPoly.length >= 3) {
      const opMode = selectionOpModeRef.current;
      selectionOpModeRef.current = 'replace';
      closeLassoAndSelect(cleanedPoly, false, opMode);
    }
  };

  return { curve, finishCurve, handlePointerUp, handlePointerCancel, handleDoubleClick };
}
