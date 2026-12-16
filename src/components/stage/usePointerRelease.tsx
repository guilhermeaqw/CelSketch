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
import { interpolatePressure, taperedEndPressure } from '../canvas/penPressure';
import { symmetryCopies } from '../../utils/symmetry';
import { cloneQuad } from '../canvas/transformHelpers';
import React, { useEffect, useCallback } from 'react';
import { Stroke } from '../../types/harmony';
import { performEncloseAndFill, performSmartBrushFill } from '../../utils/smartFill';
import { getCachedImage } from '../../utils/layerResolver';
type Inputs = {
  gesture: ReturnType<typeof useStrokeSession>;
  transformState: ReturnType<typeof useStageTransform>;
  scene: ReturnType<typeof useStageScene>;
  crop: Pick<ReturnType<typeof useStageCrop>, 'setActiveCropHandle' | 'setCropDragStart'>;
  selection: ReturnType<typeof useStageSelection>;
  surfaces: Pick<
    ReturnType<typeof useStageSurfaces>,
    'layerBitmapCacheRef' | 'scheduleLivePaint' | 'liveStrokeIdRef' | 'liveStrokeRenderedCountRef'
  >;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'showFillToast'>;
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
    isDrawing,
    liquifySessionRef,
    liquifyLastPtRef,
    setIsDrawing,
    encloseActiveRef,
    enclosePointsRef,
    draftStrokeRef,
    stabilizerCursorRef,
    shiftLineAxisRef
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
    encloseMode,
    layers,
    activeLayerId,
    bucketReference,
    currentFrame,
    canvasWidth,
    canvasHeight,
    activeColor,
    bucketTolerance,
    bucketExpand,
    bucketCloseGap,
    encloseBridgeLines,
    encloseAutoRescueGap,
    pushRecentColor,
    addStroke,
    activeArtLayer,
    activeSwatch,
    brushOpacity,
    bucketBehind,
    brushSmoothing,
    usePressure,
    symmetryMode,
    symmetrySettings,
    addStrokesBatch
  } = scene;
  const { setActiveCropHandle, setCropDragStart } = crop;
  const {
    isDraggingSelection,
    setIsDraggingSelection,
    setDragLastPt,
    lassoClosed,
    selectionPolys,
    lassoInverted,
    freeLasso,
    setLassoPoints,
    setLassoClosed,
    setSelectShapeStart,
    selectionOpModeRef,
    lassoPoints,
    closeLassoAndSelect,
    commitPolyFill
  } = selection;
  const { layerBitmapCacheRef, scheduleLivePaint, liveStrokeIdRef, liveStrokeRenderedCountRef } = surfaces;
  const { showFillToast } = feedback;
  const { connecting, lineAnchor, ellipseRuler } = ruler;

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointer.current !== event.pointerId) return;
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
    if (activeTool === 'liquify' && isDrawing && liquifySessionRef.current) {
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
    if (activeTool === 'enclosefill' && encloseActiveRef.current) {
      const poly = enclosePointsRef.current;
      enclosePointsRef.current = [];
      encloseActiveRef.current = false;
      setIsDrawing(false);
      if (poly.length >= 1) {
        const outcome =
          encloseMode === 'brush'
            ? performSmartBrushFill(
                layers,
                activeLayerId,
                bucketReference,
                currentFrame,
                canvasWidth,
                canvasHeight,
                poly,
                activeColor,
                bucketTolerance,
                bucketExpand,
                bucketCloseGap,
                lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
                lassoInverted
              )
            : poly.length >= 3
              ? performEncloseAndFill(
                  layers,
                  activeLayerId,
                  bucketReference,
                  currentFrame,
                  canvasWidth,
                  canvasHeight,
                  poly,
                  activeColor,
                  bucketTolerance,
                  bucketExpand,
                  bucketCloseGap,
                  encloseBridgeLines,
                  lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
                  lassoInverted,
                  encloseAutoRescueGap
                )
              : performSmartBrushFill(
                  layers,
                  activeLayerId,
                  bucketReference,
                  currentFrame,
                  canvasWidth,
                  canvasHeight,
                  poly,
                  activeColor,
                  bucketTolerance,
                  bucketExpand,
                  bucketCloseGap,
                  lassoClosed && selectionPolys.length > 0 ? selectionPolys : null,
                  lassoInverted
                );
        if (outcome.fill) {
          const fillRes = outcome.fill;
          getCachedImage(fillRes.dataUrl);
          for (const key of Array.from(layerBitmapCacheRef.current.keys())) {
            if (key.startsWith(`${activeLayerId}:`)) {
              layerBitmapCacheRef.current.delete(key);
            }
          }
          pushRecentColor(activeColor);
          addStroke(
            {
              id: `st-enclose-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              tool: 'image',
              artLayer: activeArtLayer,
              swatchId: activeSwatch.id,
              color: activeColor,
              size: 1,
              opacity: brushOpacity,
              smoothing: 0,
              points: [{ x: fillRes.x, y: fillRes.y }],
              imageDataUrl: fillRes.dataUrl,
              imageX: fillRes.x,
              imageY: fillRes.y,
              imageW: fillRes.w,
              imageH: fillRes.h
            },
            bucketBehind
          );
          captureTimelapseStep();
          showFillToast(outcome.message, true);
        } else {
          showFillToast(outcome.message, false);
        }
      }
      scheduleLivePaint();
      return;
    }
    if (activeTool === 'lassofill' && isDrawing) {
      const polygon = freeLasso.current ?? [];
      freeLasso.current = null;
      setIsDrawing(false);
      if (polygon.length >= 3) {
        pushRecentColor(activeColor);
        addStroke({
          id: `st-lfill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tool: 'fill',
          artLayer: activeArtLayer,
          swatchId: activeSwatch.id,
          color: activeColor,
          size: 1,
          opacity: brushOpacity,
          smoothing: 0,
          points: polygon.map((p) => ({ x: p.x, y: p.y })),
          filled: true
        });
        captureTimelapseStep();
      }
      setLassoPoints([]);
      setLassoClosed(false);
      return;
    }
    if ((activeTool === 'lasso' || activeTool === 'rectselect' || activeTool === 'ellipseselect') && isDrawing) {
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
    if (isDrawing && activeDraft) {
      // Smooth Stabilizer tail catch-up on pen-up: if EMA stabilizer lagged behind a fast flick,
      // gently pull the final 3 tapered points toward the actual lift-off cursor so the tip lands where the artist intended!
      const finalPoints = [...activeDraft.points];
      const endTarget = stabilizerCursorRef.current;
      if (
        endTarget &&
        brushSmoothing > 0 &&
        !shiftLineAxisRef.current &&
        (activeDraft.tool === 'brush' || activeDraft.tool === 'pencil' || activeDraft.tool === 'eraser') &&
        finalPoints.length >= 2
      ) {
        const lastEmitted = finalPoints[finalPoints.length - 1];
        const lagDist = Math.hypot(endTarget.x - lastEmitted.x, endTarget.y - lastEmitted.y);
        if (lagDist > 1.5 && lagDist < 180) {
          // Pull up to 65% of remaining stabilizer string with smoothly tapering pressure
          const steps = Math.max(2, Math.min(6, Math.ceil((lagDist * 0.65) / 5)));
          const p0 = lastEmitted.pressure ?? 1;
          const pEnd = taperedEndPressure(p0, endTarget.pressure, usePressure);
          for (let s = 1; s <= steps; s++) {
            const frac = (s / steps) * 0.65;
            finalPoints.push({
              x: lastEmitted.x + (endTarget.x - lastEmitted.x) * frac,
              y: lastEmitted.y + (endTarget.y - lastEmitted.y) * frac,
              elapsedMs:
                lastEmitted.elapsedMs === undefined
                  ? undefined
                  : lastEmitted.elapsedMs +
                    ((endTarget.elapsedMs ?? lastEmitted.elapsedMs) - lastEmitted.elapsedMs) * frac,
              pressure: interpolatePressure(p0, pEnd, s / steps)
            });
          }
        }
      }
      // Freeze a clean copy before committing to store
      const committed: Stroke = { ...activeDraft, points: finalPoints };
      connecting.current = null;
      lineAnchor.current =
        finalPoints.length && ['brush', 'pencil', 'eraser'].includes(committed.tool)
          ? { id: committed.id, point: finalPoints[finalPoints.length - 1] }
          : null;
      if (committed.tool !== 'eraser') {
        pushRecentColor(committed.color);
      }
      // One undo step for the entire gesture.
      const copies =
        symmetryMode === 'none' ? [] : symmetryCopies(committed, symmetrySettings, canvasWidth, canvasHeight);
      if (copies.length) {
        addStrokesBatch([committed, ...copies], committed.tool === 'eraser');
      } else {
        addStroke(committed);
      }
      captureTimelapseStep();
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
    if (activePointer.current !== event.pointerId) return;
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

  return { handlePointerUp, handlePointerCancel, handleDoubleClick };
}
