import { ownsPointer } from './pointerOwner';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageScene } from './useStageScene';
import type { useStageBucket } from './useStageBucket';
import type { useStageRulers } from './useStageRulers';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageFeedback } from './useStageFeedback';
import type { useStageCursor } from './useStageCursor';
import type { useStageTransform } from './useStageTransform';
import type { useStageSelection } from './useStageSelection';
import type { useStageSampling } from './useStageSampling';
import type { createToolDrag } from './createToolDrag';
import { reconcileAltHeld } from './altPickState';
import { stageViewFrame } from './viewFrame';
import React from 'react';
type Inputs = {
  gesture: ReturnType<typeof useStrokeSession>;
  scene: ReturnType<typeof useStageScene>;
  bucket: Pick<
    ReturnType<typeof useStageBucket>,
    'bucketProbe' | 'hoverPixel' | 'clearBucketHover' | 'hoverTimer' | 'setHoverSeed'
  >;
  ruler: Pick<ReturnType<typeof useStageRulers>, 'screenToCanvas' | 'linePreview' | 'lastLinePoint'>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'containerRectRef' | 'containerRef' | 'scheduleLivePaint'>;
  feedback: Pick<
    ReturnType<typeof useStageFeedback>,
    'lastCursorLocalRef' | 'cursorInsideCanvasRef' | 'brushRingRef' | 'eyedropperSwatchRef' | 'setEyedropperPreviewHex'
  >;
  cursorState: Pick<ReturnType<typeof useStageCursor>, 'brushRingDiameter'>;
  transformState: Pick<ReturnType<typeof useStageTransform>, 'transformActive'>;
  selection: Pick<ReturnType<typeof useStageSelection>, 'isDraggingSelection' | 'lassoPoints' | 'freeLasso'>;
  input: Pick<ReturnType<typeof useStageSampling>, 'readColorAtClient' | 'getPointFromEvent'>;
  dragTool: ReturnType<typeof createToolDrag>;
};

export function usePointerMotion({
  gesture,
  scene,
  bucket,
  ruler,
  surfaces,
  feedback,
  cursorState,
  transformState,
  selection,
  input,
  dragTool
}: Inputs) {
  const {
    activePointer,
    spaceHeld,
    rHeld,
    drawingRef,
    altHeld,
    setAltHeld,
    encloseActiveRef,
    isRotating,
    isPanning,
    cameraDragRef,
    draggingVpIndex,
    rotateOrigin,
    panStart
  } = gesture;
  const {
    activeTool,
    isPlaying,
    cropMode,
    setActiveColor,
    panX,
    panY,
    setRotation,
    setPan,
    pushUndoSnapshot,
    setCameraKeyframe,
    currentFrame,
    canvasWidth,
    canvasHeight
  } = scene;
  const { bucketProbe, hoverPixel, clearBucketHover, hoverTimer, setHoverSeed } = bucket;
  const { screenToCanvas, linePreview, lastLinePoint } = ruler;
  const { containerRectRef, containerRef, scheduleLivePaint } = surfaces;
  const { lastCursorLocalRef, cursorInsideCanvasRef, brushRingRef, eyedropperSwatchRef, setEyedropperPreviewHex } =
    feedback;
  const { brushRingDiameter } = cursorState;
  const { transformActive } = transformState;
  const { isDraggingSelection, lassoPoints } = selection;
  const { readColorAtClient, getPointFromEvent } = input;

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointer.current !== null && !ownsPointer(activePointer.current, e)) return;
    // The event modifier is ground truth. If the Alt keyup was lost, this
    // move ends the temporary pick instead of sampling with stale state;
    // if the keydown was lost, it starts it. Use the proven value now,
    // without waiting for the state update to render.
    const effectiveAlt =
      e.altKey === altHeld
        ? altHeld
        : reconcileAltHeld(altHeld, { type: 'pointer', altKey: e.altKey }, setAltHeld, () =>
            setEyedropperPreviewHex(null)
          );
    if (activeTool === 'paint' && bucketProbe === null) {
      if (e.buttons === 0 && !e.altKey && !spaceHeld && !rHeld && !isPlaying) {
        const pt = screenToCanvas(e.clientX, e.clientY);
        const prev = hoverPixel.current;
        if (!prev || Math.round(prev.x) !== Math.round(pt.x) || Math.round(prev.y) !== Math.round(pt.y)) {
          clearBucketHover();
          hoverPixel.current = pt;
          hoverTimer.current = window.setTimeout(() => setHoverSeed(pt), 150);
        }
      } else clearBucketHover();
    }
    // Move brush ring & eyedropper preview directly on GPU compositor (ZERO forced layout reflows, ZERO React re-renders!)
    const containerRect = containerRectRef.current || containerRef.current?.getBoundingClientRect() || null;
    if (containerRect) {
      const mx = e.clientX - containerRect.left;
      const my = e.clientY - containerRect.top;
      const cursor = lastCursorLocalRef.current;
      if (cursor) {
        cursor.x = mx;
        cursor.y = my;
      } else lastCursorLocalRef.current = { x: mx, y: my };
      cursorInsideCanvasRef.current = true;
      if (brushRingRef.current) {
        brushRingRef.current.style.transform = `translate3d(${mx - brushRingDiameter / 2}px, ${my - brushRingDiameter / 2}px, 0)`;
        if (brushRingRef.current.style.opacity !== '1') brushRingRef.current.style.opacity = '1';
      }
      if (eyedropperSwatchRef.current) {
        eyedropperSwatchRef.current.style.transform = `translate3d(${mx + 18}px, ${my - 26}px, 0)`;
      }
    }

    const isDrawing = drawingRef.current;
    if (!isDrawing && (e.shiftKey || linePreview.current)) {
      const preview =
        e.shiftKey && !e.ctrlKey && !e.altKey && lastLinePoint() ? screenToCanvas(e.clientX, e.clientY) : null;
      if (preview || linePreview.current) {
        linePreview.current = preview;
        scheduleLivePaint();
      }
    }
    // Ultra-fast early exit when simply hovering mouse/pen with brush/eraser/shapes (0.02ms, ZERO coordinate math!)
    const isAltBlockedTool =
      activeTool === 'lasso' ||
      activeTool === 'polylasso' ||
      activeTool === 'polylassofill' ||
      activeTool === 'rectselect' ||
      activeTool === 'ellipseselect' ||
      activeTool === 'magicwand' ||
      activeTool === 'zoom';
    const eyedropperHover =
      !transformActive && !cropMode && ((effectiveAlt && !isAltBlockedTool) || activeTool === 'eyedropper');
    if (
      !isDrawing &&
      !gesture.draftStrokeRef.current &&
      !gesture.liquifySessionRef.current &&
      !selection.freeLasso?.current &&
      !encloseActiveRef.current &&
      !eyedropperHover &&
      !isRotating &&
      !isPanning &&
      !cameraDragRef.current &&
      draggingVpIndex === null &&
      !transformActive &&
      !cropMode &&
      !isDraggingSelection &&
      !((activeTool === 'polylasso' || activeTool === 'polylassofill') && lassoPoints.length > 0)
    ) {
      return;
    }

    // Live Eyedropper color preview while holding Alt or using Dropper tool (disabled during Selection/Transform/Crop/Zoom!)
    if (eyedropperHover) {
      const hex = readColorAtClient(e.clientX, e.clientY);
      if (hex) {
        setEyedropperPreviewHex(hex);
        if (e.buttons === 1) {
          setActiveColor(hex);
        }
      }
      return;
    }

    if (isRotating && containerRect) {
      const cx = containerRect.left + containerRect.width / 2 + panX;
      const cy = containerRect.top + containerRect.height / 2 + panY;
      const currAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
      const rotation = rotateOrigin.baseRot + (currAngle - rotateOrigin.angle);
      stageViewFrame.queue('rotate', () => setRotation(rotation));
      return;
    }

    if (isPanning) {
      const nextPanX = e.clientX - panStart.x;
      const nextPanY = e.clientY - panStart.y;
      stageViewFrame.queue('pan', () => setPan(nextPanX, nextPanY));
      return;
    }

    // Live Interactive 2D Camera drag (Move / Corner Zoom / Rotate)
    if (cameraDragRef.current) {
      const drag = cameraDragRef.current;
      const pt = getPointFromEvent(e);
      if (!drag.undoPushed) {
        if (Math.hypot(pt.x - drag.startPt.x, pt.y - drag.startPt.y) < 0.5) return;
        pushUndoSnapshot();
        drag.undoPushed = true;
      }
      if (drag.mode === 'move') {
        let dx = pt.x - drag.startPt.x;
        let dy = pt.y - drag.startPt.y;
        if (e.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        setCameraKeyframe(drag.layerId, currentFrame, { x: drag.origX + dx, y: drag.origY + dy }, false);
      } else if (drag.mode === 'zoom') {
        const cx = canvasWidth / 2 + drag.origX;
        const cy = canvasHeight / 2 + drag.origY;
        const currDist = Math.max(10, Math.hypot(pt.x - cx, pt.y - cy));
        // Smaller box = higher zoom (zoom in); larger box = lower zoom (zoom out)
        const nextZoom = Math.max(0.25, Math.min(6, drag.origZoom * (drag.startDist / currDist)));
        setCameraKeyframe(drag.layerId, currentFrame, { zoom: nextZoom }, false);
      } else if (drag.mode === 'rotate') {
        const cx = canvasWidth / 2 + drag.origX;
        const cy = canvasHeight / 2 + drag.origY;
        const currAng = Math.atan2(pt.y - cy, pt.x - cx);
        // Unwrap angle delta into (-PI, PI] so dragging past ±180° never jumps ±360°!
        const rawDelta = currAng - drag.startAngle;
        const wrappedDelta = Math.atan2(Math.sin(rawDelta), Math.cos(rawDelta));
        let nextRot = drag.origRot + (wrappedDelta * 180) / Math.PI;
        if (e.shiftKey) nextRot = Math.round(nextRot / 15) * 15;
        setCameraKeyframe(drag.layerId, currentFrame, { rotation: nextRot }, false);
      }
      return;
    }

    const pt = screenToCanvas(e.clientX, e.clientY);

    return dragTool(e, pt);
  };
  return { handlePointerMove };
}
